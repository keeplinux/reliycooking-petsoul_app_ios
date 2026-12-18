#!/bin/sh
# Build the Route B app for a physical iPhone with automatic signing.
# IOS_DEVELOPMENT_TEAM is required. Set IOS_DEVICE_ID (UDID or CoreDevice
# id) to build against a connected device: a free personal team has no
# device to generate a provisioning profile from unless xcodebuild knows
# which device to register, so a generic destination fails with
# "Your team has no devices from which to generate a provisioning profile".
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
TEAM=${IOS_DEVELOPMENT_TEAM:-}
DEVICE=${IOS_DEVICE_ID:-}
APP="$ROOT/.build/native-ios-device/Build/Products/Debug-iphoneos/Silifield.app"

if [ -n "$DEVICE" ]; then
    DESTINATION="platform=iOS,id=$DEVICE"
else
    DESTINATION="generic/platform=iOS"
fi

if [ -z "$TEAM" ]; then
    echo "build-device: IOS_DEVELOPMENT_TEAM is required" >&2
    exit 1
fi

if command -v xcodegen >/dev/null 2>&1; then
    (cd "$ROOT/ios-native" && xcodegen generate)
fi

cd "$ROOT"
xcodebuild \
    -project ios-native/Silifield.xcodeproj \
    -scheme Silifield \
    -configuration Debug \
    -destination "$DESTINATION" \
    -derivedDataPath .build/native-ios-device \
    -allowProvisioningUpdates \
    -allowProvisioningDeviceRegistration \
    CODE_SIGN_STYLE=Automatic \
    DEVELOPMENT_TEAM="$TEAM" \
    build

if [ ! -d "$APP" ]; then
    echo "build-device: expected output at $APP" >&2
    exit 1
fi

"$ROOT/scripts/native/verify-hybrid-island.sh" "$APP"
