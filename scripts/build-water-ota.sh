#!/bin/bash
# 只编译，不打开串口、不烧录。依赖已安装的 ESP-IDF 和 Xtensa Rust。
set -e
umask 077
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
tools="${PETSOUL_TOOLS_DIR:-$root/../.tools}"
if [ -z "${IDF_PATH:-}" ]; then
  export IDF_TOOLS_PATH="${IDF_TOOLS_PATH:-$tools/espressif}"
  export IDF_SKIP_CHECK_SUBMODULES=1
  . "$tools/esp-idf-v5.3/export.sh"
fi
if [ -f "$tools/export-esp.sh" ]; then
  . "$tools/export-esp.sh"
fi
version_file="${IDF_PATH:?请初始化 ESP-IDF}/tools/cmake/version.cmake"
if ! grep -Eq '^set\(IDF_VERSION_MAJOR[[:space:]]+5\)' "$version_file" ||
   ! grep -Eq '^set\(IDF_VERSION_MINOR[[:space:]]+3\)' "$version_file"; then
  echo '需要 ESP-IDF 5.3.x，请切换 SDK 后重试。' >&2
  exit 1
fi
export WATER_OTA_BUILD="${1:?需要正整数构建号}"
[[ "$WATER_OTA_BUILD" =~ ^[1-9][0-9]{0,9}$ ]] && (( WATER_OTA_BUILD <= 2147483647 )) || exit 2
export CARGO_TARGET_DIR="$root/.build/water-ota"
mkdir -p "$CARGO_TARGET_DIR"
cd "$root/firmware/esp32_s3"
export ESP_IDF_SDKCONFIG_DEFAULTS="$CARGO_TARGET_DIR/sdkconfig.defaults"
if ! cat sdkconfig.defaults sdkconfig.ota | cmp -s - "$ESP_IDF_SDKCONFIG_DEFAULTS"; then
  cat sdkconfig.defaults sdkconfig.ota > "$ESP_IDF_SDKCONFIG_DEFAULTS"
fi
# 仅为未接水路的实验板构建。验证实际生成的两个配置，避免默认值被旧缓存覆盖。
set -o pipefail
cargo build --locked --features ota-lab --message-format=json-render-diagnostics |
  python3 -c 'import json, sys, pathlib
out = [pathlib.Path(d["out_dir"]) for d in map(json.loads, sys.stdin)
       if d["reason"] == "build-script-executed" and "esp-idf-sys" in d["package_id"]]
if len(out) != 1: sys.exit("无法确认 SDK 配置")
for path in ("build/config/sdkconfig.h", "build/bootloader/config/sdkconfig.h"):
    cfg = (out[0] / path).read_text().splitlines()
    if "#define CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE 1" not in cfg:
        sys.exit("未启用回退，停止构建")
    if path == "build/config/sdkconfig.h":
        for name in ("MBEDTLS_HAVE_TIME_DATE", "MBEDTLS_CERTIFICATE_BUNDLE", "MQTT_TRANSPORT_WEBSOCKET_SECURE"):
            if "#define CONFIG_" + name + " 1" not in cfg:
                sys.exit("缺少云端配置 " + name)'

out="$CARGO_TARGET_DIR/$WATER_OTA_BUILD"
bin="$CARGO_TARGET_DIR/xtensa-esp32s3-espidf/debug"
mkdir -p "$out"
test ! -e "$out/Water-$WATER_OTA_BUILD.waterota" || { echo '此版本已签名，请递增构建号。' >&2; exit 1; }
espflash save-image --chip esp32s3 --flash-size 16mb --flash-freq 80mhz --flash-mode dio \
  --partition-table "$root/docs/hardware/ota/partitions-16mb.proposed.csv" \
  --target-app-partition ota_0 "$bin/petsoul_firmware" "$out/application.bin"
cp "$bin/bootloader.bin" "$out/bootloader.bin"
