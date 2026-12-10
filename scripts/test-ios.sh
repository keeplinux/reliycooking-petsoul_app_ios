#!/bin/sh
set -eu
# The shared app must be built first; use ios/scripts/build-device-app.sh on
# a physical iPhone.
#
# The install step and the XCUITest run always target the same device. On a
# simulator this script resolves one UDID up front and reuses it for `simctl
# install` and for the xcodebuild test destination. Resolution order:
#   IOS_SIMULATOR_UDID   exact UDID, wins when set
#   IOS_SIMULATOR_NAME   simulator name, default "iPhone 17 Pro"
# When several simulators are booted at once the log lines below show which
# UDID received the install and which UDID runs the tests.

# Physical-device mode is enabled by IOS_DEVICE_ID. The value must match the
# xcodebuild physical destination and be accepted by devicectl. With
# IOS_DEVELOPMENT_TEAM set, iOS signs a dedicated Runner and uses automatic
# signing for the test runner.

BUNDLE_ID=com.pawlink.petwater
UDID=${IOS_DEVICE_ID:-}

if [ -n "$UDID" ]; then
  APP=.build/device/Build/Products/Debug-iphoneos/App.app
  if [ ! -d "$APP" ]; then
    echo "test-ios: $APP not found; build the signed device app with ios/scripts/build-device-app.sh first" >&2
    exit 1
  fi
  TEAM=${IOS_DEVELOPMENT_TEAM:-}
  if [ -z "$TEAM" ]; then
    echo "test-ios: IOS_DEVICE_ID requires IOS_DEVELOPMENT_TEAM" >&2
    exit 1
  fi
  INSTALL_RESULT=$(xcrun devicectl device install app --device "$UDID" "$APP" 2>&1)
  INSTALL_STATUS=$?
  printf '%s\n' "$INSTALL_RESULT"
  if [ "$INSTALL_STATUS" -ne 0 ]; then
    echo "test-ios: install to physical device $UDID failed" >&2
    exit "$INSTALL_STATUS"
  fi
  echo "[test-ios] physical device install: UDID=$UDID"

  xcodegen generate --spec tests/ios/project.yml
  echo "[test-ios] XCUITest destination: id=$UDID"
  xcodebuild -project tests/ios/ParityTests.xcodeproj -scheme ParityUITests \
    -destination "platform=iOS,id=$UDID" \
    -derivedDataPath .build/ios-device-tests \
    TEST_RUNNER_CODE_SIGNING_ALLOWED=YES \
    TEST_RUNNER_DEVELOPMENT_TEAM="$TEAM" \
    TEST_RUNNER_IOS_DEVICE_ID="$UDID" \
    -allowProvisioningUpdates \
    -allowProvisioningDeviceRegistration test
  exit $?
fi

APP=.build/ios/Build/Products/Debug-iphonesimulator/App.app

if [ ! -d "$APP" ]; then
  echo "test-ios: $APP not found; run npm run build:ios first" >&2
  exit 1
fi

if [ -n "${IOS_SIMULATOR_UDID:-}" ]; then
  UDID=$IOS_SIMULATOR_UDID
  LINE=$(xcrun simctl list devices available | grep -F "($UDID)" | head -n 1 || true)
  if [ -z "$LINE" ]; then
    echo "test-ios: IOS_SIMULATOR_UDID=$UDID is not in 'simctl list devices'" >&2
    exit 1
  fi
  NAME=$(printf '%s\n' "$LINE" | sed -E 's/^[[:space:]]*(.*) \([0-9A-Fa-f-]{36}\) \(.*$/\1/')
else
  NAME=${IOS_SIMULATOR_NAME:-iPhone 17 Pro}
  MATCHES=$(xcrun simctl list devices available | grep -F "$NAME (" || true)
  COUNT=$(printf '%s\n' "$MATCHES" | grep -c . || true)
  if [ "$COUNT" -eq 0 ]; then
    echo "test-ios: no available simulator named '$NAME'; set IOS_SIMULATOR_NAME or IOS_SIMULATOR_UDID" >&2
    exit 1
  fi
  if [ "$COUNT" -gt 1 ]; then
    echo "test-ios: more than one simulator is named '$NAME'; set IOS_SIMULATOR_UDID to pick one:" >&2
    printf '%s\n' "$MATCHES" >&2
    exit 1
  fi
  UDID=$(printf '%s\n' "$MATCHES" | sed -E 's/.*\(([0-9A-Fa-f-]{36})\) \(.*$/\1/')
fi

echo "[test-ios] target simulator: $NAME (UDID=$UDID)"
echo "[test-ios] booted simulators before this run:"
xcrun simctl list devices booted | grep -F '(' | grep -E '\([0-9A-Fa-f-]{36}\) \(Booted\)' || echo "  (none)"

if ! xcrun simctl list devices booted | grep -Fq "($UDID)"; then
  echo "[test-ios] booting $NAME (UDID=$UDID)"
  xcrun simctl boot "$UDID" 2>/dev/null || true
  xcrun simctl bootstatus "$UDID" -b
fi

# Reinstall from scratch so UI tests always start from a clean app data state.
xcrun simctl uninstall "$UDID" "$BUNDLE_ID" 2>/dev/null || true
echo "[test-ios] install $APP -> UDID=$UDID"
xcrun simctl install "$UDID" "$APP"
if xcrun simctl listapps "$UDID" | grep -q "$BUNDLE_ID"; then
  echo "[test-ios] confirmed $BUNDLE_ID is installed on UDID=$UDID"
else
  echo "test-ios: $BUNDLE_ID is missing on UDID=$UDID after install" >&2
  exit 1
fi

xcodegen generate --spec tests/ios/project.yml
echo "[test-ios] XCUITest destination: id=$UDID"
xcodebuild -project tests/ios/ParityTests.xcodeproj -scheme ParityUITests \
  -destination "platform=iOS Simulator,id=$UDID" \
  -derivedDataPath .build/ios-tests CODE_SIGNING_ALLOWED=NO test
