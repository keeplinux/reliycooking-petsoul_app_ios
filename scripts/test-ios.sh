#!/bin/sh
set -eu
# The shared app must be built first; use npm run build:ios.
#
# The install step and the XCUITest run always target the same simulator:
# this script resolves one UDID up front and reuses it for `simctl install`
# and for the xcodebuild test destination. Resolution order:
#   IOS_SIMULATOR_UDID   exact UDID, wins when set
#   IOS_SIMULATOR_NAME   simulator name, default "iPhone 17 Pro"
# When several simulators are booted at once the log lines below show which
# UDID received the install and which UDID runs the tests.

APP=.build/ios/Build/Products/Debug-iphonesimulator/App.app
BUNDLE_ID=com.pawlink.petwater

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
