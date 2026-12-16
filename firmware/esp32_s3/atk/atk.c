// 正点原子 DNESP32S3 大板，接口由 Rust 主循环串行调用。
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
#include "esp_log.h"
#include "esp_psram.h"
#include "esp_random.h"
#include "esp_vfs_fat.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "sdmmc_cmd.h"

#define TAG "atk"
#define XL_ADDR 0x20
#define XL_OUT 2
#define XL_DIR 6
#define PWDN (1u << 4)
#define RESET_N (1u << 5)
#define PHOTO_DIR "/sd/PETSOUL"

static bool camera_ready;
static sdmmc_card_t *card;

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
    camera_ready = probe_camera();
    bool mounted = mount_card();
    return (camera_ready ? 1u : 0u) | (mounted ? 2u : 0u);
}

static bool valid_jpeg(const uint8_t *data, size_t len)
{
    return data && len >= 4 && data[0] == 0xff && data[1] == 0xd8 &&
           data[len - 2] == 0xff && data[len - 1] == 0xd9;
}

size_t atk_capture(uint8_t *out, size_t capacity)
{
    if (!camera_ready || !out) return 0;
    const camera_config_t cfg = {
        .pin_reset = -1, .pin_pwdn = -1,
        .pin_xclk = -1, .xclk_freq_hz = 24000000, // MC5640 板载晶振
        .pin_sccb_sda = -1, .pin_sccb_scl = -1, .sccb_i2c_port = I2C_NUM_1,
        .pin_d0 = 4, .pin_d1 = 5, .pin_d2 = 6, .pin_d3 = 7,
        .pin_d4 = 15, .pin_d5 = 16, .pin_d6 = 17, .pin_d7 = 18,
        .pin_vsync = 47, .pin_href = 48, .pin_pclk = 45,
        .pixel_format = PIXFORMAT_JPEG, .frame_size = FRAMESIZE_VGA,
        .jpeg_quality = 14, .fb_count = 1, .fb_location = CAMERA_FB_IN_PSRAM,
        .grab_mode = CAMERA_GRAB_WHEN_EMPTY,
    };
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
        return 0;
    }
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
