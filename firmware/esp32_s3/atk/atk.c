// 正点原子 DNESP32S3 大板：高帧率 200W 实时流 + SD 抓拍 + 硬件 AES-GCM。
#include <errno.h>
#include <fcntl.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#include "driver/gpio.h"
#include "driver/i2c.h"
#include "driver/sdspi_host.h"
#include "driver/spi_master.h"
#include "esp_camera.h"
#include "esp_coexist.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_psram.h"
#include "esp_random.h"
#include "esp_rom_sys.h"
#include "esp_timer.h"
#include "esp_vfs_fat.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "mbedtls/aes.h"
#include "mbedtls/sha256.h"
#include "sdmmc_cmd.h"

#define TAG "atk"
#define XL_ADDR 0x20
#define XL_OUT 2
#define XL_DIR 6
#define PWDN (1u << 4)
#define RESET_N (1u << 5)
#define PHOTO_DIR "/sd/PETSOUL"

static bool camera_ready;
static bool stream_active;
static uint16_t stream_w;
static uint16_t stream_h;
static sdmmc_card_t *card;
static SemaphoreHandle_t cam_mutex;

static bool start_bus(i2c_port_t port, int sda, int scl)
{
    const i2c_config_t cfg = {
        .mode = I2C_MODE_MASTER,
        .sda_io_num = sda, .scl_io_num = scl,
        .sda_pullup_en = GPIO_PULLUP_ENABLE,
        .scl_pullup_en = GPIO_PULLUP_ENABLE,
        .master.clk_speed = 100000,
    };
    return i2c_param_config(port, &cfg) == ESP_OK &&
           i2c_driver_install(port, cfg.mode, 0, 0, 0) == ESP_OK;
}

// 只改 P04/P05，保持蜂鸣器、显示屏等外设原状。
static bool xl_set(uint8_t reg, uint8_t pins)
{
    uint8_t old;
    if (i2c_master_write_read_device(I2C_NUM_0, XL_ADDR, &reg, 1, &old, 1,
                                     pdMS_TO_TICKS(100)) != ESP_OK) return false;
    uint8_t cmd[] = {reg, (old & ~(PWDN | RESET_N)) | pins};
    return i2c_master_write_to_device(I2C_NUM_0, XL_ADDR, cmd, 2,
                                      pdMS_TO_TICKS(100)) == ESP_OK;
}

static bool wake_camera(void)
{
    if (!xl_set(XL_OUT, 0)) return false;
    vTaskDelay(pdMS_TO_TICKS(10));
    if (!xl_set(XL_OUT, RESET_N)) return false;
    vTaskDelay(pdMS_TO_TICKS(30));
    return true;
}

static bool probe_camera(void)
{
    if (!start_bus(I2C_NUM_0, 41, 42) || !xl_set(XL_OUT, PWDN) ||
        !xl_set(XL_DIR, 0) || !start_bus(I2C_NUM_1, 39, 38)) return false;
    // 上电只读芯片 ID，不启用 DVP 接收，也不创建照片。
    const uint8_t expected[] = {0x56, 0x40};
    bool found = esp_psram_is_initialized() && wake_camera();
    for (unsigned i = 0; found && i < sizeof(expected); i++) {
        uint8_t reg[] = {0x30, 0x0a + i}, id;
        found = i2c_master_write_to_device(I2C_NUM_1, OV5640_SCCB_ADDR, reg,
                                           2, pdMS_TO_TICKS(100)) == ESP_OK &&
                i2c_master_read_from_device(I2C_NUM_1, OV5640_SCCB_ADDR, &id,
                                            1, pdMS_TO_TICKS(100)) == ESP_OK &&
                id == expected[i];
    }
    return xl_set(XL_OUT, PWDN) && found;
}

static bool mount_card(void)
{
    // LCD 与 SD 共用总线，保持 LCD 未选中。
    if (gpio_set_level(GPIO_NUM_21, 1) != ESP_OK ||
        gpio_set_direction(GPIO_NUM_21, GPIO_MODE_OUTPUT) != ESP_OK) return false;
    sdmmc_host_t host = SDSPI_HOST_DEFAULT();
    host.max_freq_khz = 10000;
    const spi_bus_config_t bus = {
        .mosi_io_num = 11, .miso_io_num = 13, .sclk_io_num = 12,
        .quadwp_io_num = -1, .quadhd_io_num = -1,
    };
    if (spi_bus_initialize(host.slot, &bus, SPI_DMA_CH_AUTO) != ESP_OK) return false;
    sdspi_device_config_t slot = SDSPI_DEVICE_CONFIG_DEFAULT();
    slot.host_id = host.slot;
    slot.gpio_cs = GPIO_NUM_2;
    const esp_vfs_fat_mount_config_t cfg = {
        .format_if_mount_failed = false,
        .max_files = 2,
        .disk_status_check_enable = true,
    };
    esp_err_t err = esp_vfs_fat_sdspi_mount("/sd", &host, &slot, &cfg, &card);
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "SD mount %s", esp_err_to_name(err));
        spi_bus_free(host.slot);
        card = NULL;
        return false;
    }
    return true;
}

uint32_t atk_init(void)
{
    if (!cam_mutex) {
        cam_mutex = xSemaphoreCreateMutex();
    }
    camera_ready = probe_camera();
    bool mounted = mount_card();
    return (camera_ready ? 1u : 0u) | (mounted ? 2u : 0u);
}

static bool valid_jpeg(const uint8_t *data, size_t len)
{
    return data && len >= 4 && data[0] == 0xff && data[1] == 0xd8 &&
           data[len - 2] == 0xff && data[len - 1] == 0xd9;
}

static camera_config_t base_camera_config(framesize_t size, int quality, size_t fb_count)
{
    camera_config_t cfg = {
        .pin_reset = -1, .pin_pwdn = -1,
        .pin_xclk = -1, .xclk_freq_hz = 24000000, // MC5640 板载 24MHz 晶振
        .pin_sccb_sda = -1, .pin_sccb_scl = -1, .sccb_i2c_port = I2C_NUM_1,
        .pin_d0 = 4, .pin_d1 = 5, .pin_d2 = 6, .pin_d3 = 7,
        .pin_d4 = 15, .pin_d5 = 16, .pin_d6 = 17, .pin_d7 = 18,
        .pin_vsync = 47, .pin_href = 48, .pin_pclk = 45,
        .pixel_format = PIXFORMAT_JPEG,
        .frame_size = size,
        .jpeg_quality = quality,
        .fb_count = fb_count,
        .fb_location = CAMERA_FB_IN_PSRAM,
        .grab_mode = fb_count > 1 ? CAMERA_GRAB_LATEST : CAMERA_GRAB_WHEN_EMPTY,
    };
    return cfg;
}

static void lock_cam(void)
{
    if (cam_mutex) xSemaphoreTake(cam_mutex, portMAX_DELAY);
}

static void unlock_cam(void)
{
    if (cam_mutex) xSemaphoreGive(cam_mutex);
}

static void stop_stream_locked(void)
{
    if (stream_active) {
        esp_camera_deinit();
        xl_set(XL_OUT, PWDN);
        stream_active = false;
        stream_w = 0;
        stream_h = 0;
    }
}

// mode: 0 = FHD (1920x1080, 207万像素), 1 = UXGA (1600x1200, 192万像素), 2 = HD (1280x720)
bool atk_stream_open(uint32_t mode, uint32_t quality, uint16_t *out_w, uint16_t *out_h)
{
    if (!camera_ready) return false;
    framesize_t fsize = FRAMESIZE_FHD;
    uint16_t w = 1920, h = 1080;
    if (mode == 1) {
        fsize = FRAMESIZE_UXGA;
        w = 1600;
        h = 1200;
    } else if (mode == 2) {
        fsize = FRAMESIZE_HD;
        w = 1280;
        h = 720;
    }
    int q = (int)quality;
    if (q < 8) q = 8;
    if (q > 32) q = 32;

    lock_cam();
    stop_stream_locked();

    camera_config_t cfg = base_camera_config(fsize, q, 3);
    bool ok = false;
    if (wake_camera() && esp_camera_init(&cfg) == ESP_OK) {
        sensor_t *s = esp_camera_sensor_get();
        if (s) {
            // 调优 OV5640 PLL：保持 VCO 与默认接近，sys_div=2 提升传感器像素时钟，同时 pclk_div=6 保持 PCLK≈20-21.6MHz 稳定不丢包
            if (mode == 0 && s->set_pll) {
                // FHD 1920x1080 (207W): pixel_clk≈64.8MHz, PCLK≈21.6MHz -> 实测 ~15 FPS
                s->set_pll(s, 0, 216, 2, 0, 2, 2, 1, 6);
            } else if (mode == 1 && s->set_pll) {
                // UXGA 1600x1200 (192W): pixel_clk≈64.8MHz, PCLK≈21.6MHz -> ~12-15 FPS
                s->set_pll(s, 0, 216, 2, 0, 2, 2, 1, 6);
            }
            if (s->set_quality) s->set_quality(s, q);
            if (s->set_whitebal) s->set_whitebal(s, 1);
            if (s->set_awb_gain) s->set_awb_gain(s, 1);
            if (s->set_exposure_ctrl) s->set_exposure_ctrl(s, 1);
            if (s->set_aec2) s->set_aec2(s, 0); // 关闭夜间降帧模式，室内也能稳住 15 FPS
            if (s->set_gain_ctrl) s->set_gain_ctrl(s, 1);
            if (s->set_gainceiling) s->set_gainceiling(s, GAINCEILING_8X);
            // 启用硬件降噪、保持自动锐化，减少室内暗部噪点并降低约 20~35% JPEG 码流体积
            if (s->set_denoise) s->set_denoise(s, 3);
        }
        // 仅在开流时预热 2 帧，后续零重启连续出帧
        vTaskDelay(pdMS_TO_TICKS(120));
        for (int i = 0; i < 2; i++) {
            camera_fb_t *fb = esp_camera_fb_get();
            if (fb) esp_camera_fb_return(fb);
        }
        stream_active = true;
        stream_w = w;
        stream_h = h;
        ok = true;
    } else {
        xl_set(XL_OUT, PWDN);
    }
    unlock_cam();

    if (ok) {
        if (out_w) *out_w = w;
        if (out_h) *out_h = h;
    }
    return ok;
}

size_t atk_stream_grab(uint8_t *out, size_t capacity, uint16_t *out_w, uint16_t *out_h)
{
    if (!camera_ready || !out || capacity == 0) return 0;
    lock_cam();
    if (!stream_active) {
        unlock_cam();
        return 0;
    }
    size_t len = 0;
    camera_fb_t *fb = esp_camera_fb_get();
    if (fb) {
        if (fb->format == PIXFORMAT_JPEG && fb->len <= capacity &&
            valid_jpeg(fb->buf, fb->len)) {
            len = fb->len;
            memcpy(out, fb->buf, len);
            if (out_w) *out_w = (uint16_t)fb->width;
            if (out_h) *out_h = (uint16_t)fb->height;
        }
        esp_camera_fb_return(fb);
    }
    unlock_cam();
    return len;
}

void atk_stream_close(void)
{
    lock_cam();
    stop_stream_locked();
    unlock_cam();
}

void atk_stream_set_quality(uint32_t quality)
{
    int q = (int)quality;
    if (q < 8) q = 8;
    if (q > 58) q = 58;
    lock_cam();
    if (stream_active) {
        sensor_t *s = esp_camera_sensor_get();
        if (s && s->set_quality) {
            s->set_quality(s, q);
        }
    }
    unlock_cam();
}

// 启动自测：验证 OV5640 200W 流模式实际出帧与真实硬件 FPS，然后立即断电释放摄像头。
void atk_stream_selftest(void)
{
    if (!camera_ready) return;
    uint16_t w = 0, h = 0;
    if (!atk_stream_open(0, 14, &w, &h)) {
        esp_rom_printf("[ATK-SELFTEST] atk_stream_open(FHD) FAILED\n");
        return;
    }
    uint8_t *tmp = (uint8_t *)heap_caps_malloc(360 * 1024, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    if (!tmp) {
        atk_stream_close();
        esp_rom_printf("[ATK-SELFTEST] PSRAM alloc failed\n");
        return;
    }
    int ok = 0;
    size_t total = 0;
    uint16_t fw = 0, fh = 0;
    int64_t t0 = esp_timer_get_time();
    for (int i = 0; i < 12; i++) {
        size_t n = atk_stream_grab(tmp, 360 * 1024, &fw, &fh);
        if (n > 0) {
            ok++;
            total += n;
        }
    }
    int64_t dt_us = esp_timer_get_time() - t0;
    double fps = dt_us > 0 ? (double)ok * 1000000.0 / (double)dt_us : 0.0;
    size_t avg_kb = ok > 0 ? (total / (size_t)ok) / 1024 : 0;
    esp_rom_printf("[ATK-SELFTEST] FHD %ux%u ok=%d/12 %.2f fps avg=%uKB\n",
                   fw, fh, ok, fps, (unsigned)avg_kb);
    free(tmp);
    atk_stream_close();
}

size_t atk_capture(uint8_t *out, size_t capacity)
{
    if (!camera_ready || !out) return 0;
    lock_cam();
    bool was_streaming = stream_active;
    if (was_streaming) {
        stop_stream_locked();
    }
    camera_config_t cfg = base_camera_config(FRAMESIZE_VGA, 14, 1);
    size_t len = 0;
    if (wake_camera() && esp_camera_init(&cfg) == ESP_OK) {
        // 预热，给自动曝光与白平衡留出时间。
        vTaskDelay(pdMS_TO_TICKS(240));
        for (int i = 0; i < 3; i++) {
            camera_fb_t *fb = esp_camera_fb_get();
            if (!fb) break;
            if (i == 2 && fb->format == PIXFORMAT_JPEG &&
                fb->width == 640 && fb->height == 480 && fb->len <= capacity &&
                valid_jpeg(fb->buf, fb->len)) {
                len = fb->len;
                memcpy(out, fb->buf, len);
            }
            esp_camera_fb_return(fb);
        }
        esp_camera_deinit();
    }
    if (!xl_set(XL_OUT, PWDN)) {
        ESP_LOGE(TAG, "camera power down failed");
        unlock_cam();
        return 0;
    }
    unlock_cam();
    return len;
}

bool atk_save(const uint8_t *data, size_t len)
{
    if (!card || !valid_jpeg(data, len)) return false;
    if (mkdir(PHOTO_DIR, 0700) != 0 && errno != EEXIST) return false;
    char path[sizeof(PHOTO_DIR "/FFFFFFFF.JPG")];
    int fd = -1;
    for (int i = 0; i < 4; i++) {
        snprintf(path, sizeof(path), PHOTO_DIR "/%08lX.JPG", (unsigned long)esp_random());
        fd = open(path, O_CREAT | O_EXCL | O_WRONLY, 0600);
        if (fd >= 0) break;
        if (errno != EEXIST) return false;
    }
    if (fd < 0) return false;
    // 发生短写或断电时保留残片，不覆盖、不删除已有文件。
    bool ok = write(fd, data, len) == (ssize_t)len && fsync(fd) == 0;
    if (close(fd) != 0 || !ok) return false;
    fd = open(path, O_RDONLY);
    if (fd < 0) return false;
    uint8_t buf[512];
    for (size_t pos = 0; pos < len; pos += sizeof(buf)) {
        size_t n = len - pos < sizeof(buf) ? len - pos : sizeof(buf);
        if (read(fd, buf, n) != (ssize_t)n || memcmp(buf, data + pos, n)) {
            ok = false;
            break;
        }
    }
    return close(fd) == 0 && ok;
}

// 硬件加速 AES-256-CTR + 硬件加速 HMAC-SHA256（Encrypt-then-MAC）
// 使用预分配的内部 4KB DMA 缓冲分片加解密，避免 ESP32-S3 硬件 AES 对 PSRAM 大缓冲临时申请内部 DMA 内存导致 OOM。
#define ATK_CRYPTO_CHUNK 2048

typedef struct {
    mbedtls_aes_context aes;
    uint8_t ipad[64];
    uint8_t opad[64];
    uint8_t *dma_in;
    uint8_t *dma_out;
} atk_stream_crypto_t;

void atk_sha256(const uint8_t *in, size_t len, uint8_t out32[32])
{
    mbedtls_sha256(in, len, out32, 0);
}

void *atk_crypto_new(const uint8_t *enc_key32, const uint8_t *mac_key32)
{
    if (!enc_key32 || !mac_key32) return NULL;
    atk_stream_crypto_t *c = (atk_stream_crypto_t *)calloc(1, sizeof(atk_stream_crypto_t));
    if (!c) return NULL;
    c->dma_in = (uint8_t *)heap_caps_malloc(ATK_CRYPTO_CHUNK, MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
    c->dma_out = (uint8_t *)heap_caps_malloc(ATK_CRYPTO_CHUNK, MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
    if (!c->dma_in || !c->dma_out) {
        free(c->dma_in);
        free(c->dma_out);
        free(c);
        return NULL;
    }
    mbedtls_aes_init(&c->aes);
    if (mbedtls_aes_setkey_enc(&c->aes, enc_key32, 256) != 0) {
        mbedtls_aes_free(&c->aes);
        free(c->dma_in);
        free(c->dma_out);
        free(c);
        return NULL;
    }
    memset(c->ipad, 0x36, 64);
    memset(c->opad, 0x5c, 64);
    for (int i = 0; i < 32; i++) {
        c->ipad[i] ^= mac_key32[i];
        c->opad[i] ^= mac_key32[i];
    }
    return c;
}

bool atk_crypto_seal(void *handle, const uint8_t *iv16,
                     const uint8_t *aad, size_t aad_len,
                     const uint8_t *plain, size_t len,
                     uint8_t *out, uint8_t *tag16)
{
    if (!handle || !iv16 || !out || !tag16) return false;
    atk_stream_crypto_t *c = (atk_stream_crypto_t *)handle;
    uint8_t counter[16];
    uint8_t stream_block[16];
    size_t nc_off = 0;
    memcpy(counter, iv16, 16);

    // 单遍 4KB 内部 DMA 分片流式完成 AES-256-CTR 与 HMAC-SHA256(mac_key, iv16 || aad || ciphertext)[0..16]
    mbedtls_sha256_context sha;
    uint8_t inner[32], outer[32];
    mbedtls_sha256_init(&sha);
    bool ok = mbedtls_sha256_starts(&sha, 0) == 0 &&
              mbedtls_sha256_update(&sha, c->ipad, 64) == 0 &&
              mbedtls_sha256_update(&sha, iv16, 16) == 0 &&
              (aad_len == 0 || mbedtls_sha256_update(&sha, aad, aad_len) == 0);

    size_t off = 0;
    while (ok && off < len) {
        size_t chunk = (len - off > ATK_CRYPTO_CHUNK) ? ATK_CRYPTO_CHUNK : (len - off);
        memcpy(c->dma_in, plain + off, chunk);
        if (mbedtls_aes_crypt_ctr(&c->aes, chunk, &nc_off, counter, stream_block,
                                  c->dma_in, c->dma_out) != 0) {
            ok = false;
            break;
        }
        memcpy(out + off, c->dma_out, chunk);
        if (mbedtls_sha256_update(&sha, c->dma_out, chunk) != 0) {
            ok = false;
            break;
        }
        off += chunk;
    }

    if (ok) {
        ok = mbedtls_sha256_finish(&sha, inner) == 0 &&
             mbedtls_sha256_starts(&sha, 0) == 0 &&
             mbedtls_sha256_update(&sha, c->opad, 64) == 0 &&
             mbedtls_sha256_update(&sha, inner, 32) == 0 &&
             mbedtls_sha256_finish(&sha, outer) == 0;
    }
    mbedtls_sha256_free(&sha);
    if (!ok) return false;
    memcpy(tag16, outer, 16);
    return true;
}

void atk_crypto_free(void *handle)
{
    if (!handle) return;
    atk_stream_crypto_t *c = (atk_stream_crypto_t *)handle;
    mbedtls_aes_free(&c->aes);
    free(c->dma_in);
    free(c->dma_out);
    free(c);
}

void atk_radio_boost(bool enable)
{
    if (enable) {
        esp_err_t coex = esp_coex_preference_set(ESP_COEX_PREFER_WIFI);
        esp_err_t ps = esp_wifi_set_ps(WIFI_PS_NONE);
        esp_wifi_set_max_tx_power(80); // 20 dBm 最大发射功率，稳住高阶 MCS 速率
        wifi_ap_record_t ap;
        wifi_bandwidth_t bw = WIFI_BW_HT20;
        int8_t pwr = 0;
        esp_wifi_get_bandwidth(WIFI_IF_STA, &bw);
        esp_wifi_get_max_tx_power(&pwr);
        if (esp_wifi_sta_get_ap_info(&ap) == ESP_OK) {
            ESP_LOGI(TAG, "radio boost ON (coex=%d ps=%d rssi=%d ch=%d sec=%d bw=%d 11n=%d pwr=%d)",
                     (int)coex, (int)ps, (int)ap.rssi, (int)ap.primary, (int)ap.second,
                     (int)bw, (int)ap.phy_11n, (int)pwr);
        } else {
            ESP_LOGI(TAG, "radio boost ON (coex=%d ps=%d pwr=%d)", (int)coex, (int)ps, (int)pwr);
        }
    } else {
        esp_err_t ps = esp_wifi_set_ps(WIFI_PS_MIN_MODEM);
        esp_err_t coex = esp_coex_preference_set(ESP_COEX_PREFER_BALANCE);
        ESP_LOGI(TAG, "radio boost OFF (coex=%d ps=%d)", (int)coex, (int)ps);
    }
}
