#!/bin/sh
# Install the device build onto a paired iPhone. Pass the device identifier
# as the first argument or set IOS_DEVICE_ID.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
APP="$ROOT/.build/native-ios-device/Build/Products/Debug-iphoneos/Silifield.app"
DEVICE=${1:-${IOS_DEVICE_ID:-}}

if [ -z "$DEVICE" ]; then
    echo "install-device: device identifier is required (argument or IOS_DEVICE_ID)" >&2
    exit 1
fi

if [ ! -d "$APP" ]; then
    echo "install-device: build the device app first: scripts/native/build-device.sh" >&2
    exit 1
fi

xcrun devicectl device install app --device "$DEVICE" "$APP"
