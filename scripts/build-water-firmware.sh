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
node scripts/prepare-water-identity.mjs "$@"
cd "$root/firmware/esp32_s3"
export CARGO_TARGET_DIR="$root/.build/esp32-s3"
cargo build --locked
test -s "$CARGO_TARGET_DIR/xtensa-esp32s3-espidf/debug/petsoul_firmware"
echo 'ESP32-S3 固件已生成，仅限已选设备本地使用。'
