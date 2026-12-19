#!/bin/bash
# 仅构建正点原子 DNESP32S3，隔离组件和 Cargo 缓存，不打开串口。
set -euo pipefail
umask 077
root="$(cd "$(dirname "$0")/.." && pwd)"
tools="${PETSOUL_TOOLS_DIR:-$root/../.tools}"
camera="$tools/esp32-camera-2.0.16"
rev=920996f51ca75d5b83fa84efd60d745c48f23189
if [ ! -d "$camera" ]; then
  git clone --depth 1 --branch v2.0.16 https://github.com/espressif/esp32-camera.git "$camera"
fi
test "$(git -C "$camera" rev-parse HEAD)" = "$rev"
set +u
export IDF_TOOLS_PATH="${IDF_TOOLS_PATH:-$tools/espressif}"
export IDF_SKIP_CHECK_SUBMODULES=1
. "$tools/esp-idf-v5.3/export.sh"
. "$tools/export-esp.sh"
set -u
export CARGO_TARGET_DIR="$root/.build/water-atk"
project="$CARGO_TARGET_DIR/project"
src="$root/firmware/esp32_s3"
mkdir -p "$project/esp32-camera" "$project/.cargo"
cd "$project"
for name in src build.rs vendor rust-toolchain.toml Cargo.lock atk .cargo/config.toml; do
  ln -sfn "$src/$name" "$name"
done
# 只需要传感器原生 JPEG。去掉转换器和对应的外部解码依赖。
git -C "$camera" archive "$rev" driver sensors target Kconfig | tar -x -C esp32-camera
sed -i.bak '/#include "img_converters.h"/d' esp32-camera/driver/include/esp_camera.h
# 锁定的驱动默认每帧等待 4 秒，三帧会超出 App 的抓拍时限。
sed -i.bak 's/^#define FB_GET_TIMEOUT (4000 /#define FB_GET_TIMEOUT (1000 /' esp32-camera/driver/esp_camera.c
grep -q '^#define FB_GET_TIMEOUT (1000 ' esp32-camera/driver/esp_camera.c
cat >esp32-camera/CMakeLists.txt <<'CMAKE'
file(GLOB sensors "sensors/*.c")
idf_component_register(
  SRCS driver/esp_camera.c driver/cam_hal.c driver/sensor.c driver/sccb.c
       target/esp32s3/ll_cam.c ${sensors}
  INCLUDE_DIRS driver/include
  PRIV_INCLUDE_DIRS driver/private_include sensors/private_include target/private_include
  REQUIRES driver PRIV_REQUIRES freertos nvs_flash esp_timer)
CMAKE
sed 's/"mqtt"\]/"mqtt", "atk"\]/' "$src/Cargo.toml" > Cargo.toml
cat >>Cargo.toml <<'TOML'

[[package.metadata.esp-idf-sys.extra_components]]
component_dirs = ["atk", "esp32-camera"]
TOML
export WATER_OTA_BUILD="${1:-1}"
[[ "$WATER_OTA_BUILD" =~ ^[1-9][0-9]{0,9}$ ]] && (( WATER_OTA_BUILD <= 2147483647 )) || exit 2
export ESP_IDF_SDKCONFIG_DEFAULTS="$project/sdkconfig.defaults"
{ sed '/^CONFIG_ESP_MAIN_TASK_STACK_SIZE=/d' "$src/sdkconfig.defaults"; cat "$src/sdkconfig.ota"; cat atk/sdkconfig.defaults; } >sdkconfig.defaults
# 外部组件的 C 源码变动也要触发 esp-idf-sys 重建。
fingerprint="$(cat atk/atk.c atk/CMakeLists.txt sdkconfig.defaults "$root/scripts/build-water-atk.sh" | shasum -a 256)"
if [ -f .last-build ] && [ "$(cat .last-build)" != "$fingerprint" ]; then
  cargo clean --target xtensa-esp32s3-espidf -p esp-idf-sys
fi
cargo build --locked --features atk,ota-lab --message-format=json-render-diagnostics |
  python3 -c 'import json, pathlib, sys
out = [pathlib.Path(d["out_dir"]) for d in map(json.loads, sys.stdin)
       if d["reason"] == "build-script-executed" and "esp-idf-sys" in d["package_id"]]
if len(out) != 1: sys.exit("无法确认 SDK 配置")
cfg = (out[0] / "build/config/sdkconfig.h").read_text().splitlines()
for name in ("SPIRAM_MODE_OCT 1", "OV5640_SUPPORT 1", "SCCB_HARDWARE_I2C_PORT1 1",
             "CAMERA_CORE1 1", "CAMERA_JPEG_MODE_FRAME_SIZE 393216",
             "ESP_MAIN_TASK_STACK_SIZE 16384",
             "MBEDTLS_EXTERNAL_MEM_ALLOC 1", "SPIRAM_TRY_ALLOCATE_WIFI_LWIP 1",
             "LWIP_TCP_SND_BUF_DEFAULT 65534",
             "BOOTLOADER_APP_ROLLBACK_ENABLE 1", "MBEDTLS_HAVE_TIME_DATE 1",
             "MBEDTLS_CERTIFICATE_BUNDLE 1", "MQTT_TRANSPORT_WEBSOCKET_SECURE 1"):
    if "#define CONFIG_" + name not in cfg: sys.exit("板型配置缺失 " + name)
bcfg = (out[0] / "build/bootloader/config/sdkconfig.h").read_text().splitlines()
if "#define CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE 1" not in bcfg:
    sys.exit("引导程序未启用回退")'
echo "$fingerprint" >.last-build
bin="$CARGO_TARGET_DIR/xtensa-esp32s3-espidf/debug"
out="$CARGO_TARGET_DIR/$WATER_OTA_BUILD"
mkdir -p "$out"
espflash save-image --chip esp32s3 --flash-size 16mb --flash-freq 80mhz --flash-mode dio \
  --partition-table "$root/docs/hardware/ota/partitions-16mb.proposed.csv" \
  --target-app-partition ota_0 "$bin/petsoul_firmware" "$out/application.bin"
cp "$out/application.bin" "$CARGO_TARGET_DIR/application.bin"
cp "$bin/bootloader.bin" "$out/bootloader.bin"
cp "$bin/bootloader.bin" "$CARGO_TARGET_DIR/bootloader.bin"
