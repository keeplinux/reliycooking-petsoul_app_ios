#!/bin/sh
set -eu

PROJECT=ios/App/App.xcodeproj
APP=.build/ios-device/Build/Products/Debug-iphoneos/App.app
TEAM=${IOS_DEVELOPMENT_TEAM:-}

if [ -z "$TEAM" ]; then
  echo "build-device-app: IOS_DEVELOPMENT_TEAM is required" >&2
  exit 1
fi

xcodebuild -project "$PROJECT" -scheme App -configuration Debug \
  -destination 'generic/platform=iOS' \
  -derivedDataPath .build/ios-device \
  -allowProvisioningUpdates \
  -allowProvisioningDeviceRegistration \
  CODE_SIGN_STYLE=Automatic \
  DEVELOPMENT_TEAM="$TEAM" build

if [ ! -d "$APP" ]; then
  echo "build-device-app: expected output at $APP" >&2
  exit 1
fi
