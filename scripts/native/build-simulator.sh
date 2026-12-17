#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
DESTINATION=${1:-platform=iOS\ Simulator,name=iPhone\ 17}

if command -v xcodegen >/dev/null 2>&1; then
    (cd "$ROOT/ios-native" && xcodegen generate)
fi

cd "$ROOT"
xcodebuild \
    -project ios-native/Silifield.xcodeproj \
    -scheme Silifield \
    -configuration Debug \
    -destination "$DESTINATION" \
    -derivedDataPath .build/native-ios \
    CODE_SIGNING_ALLOWED=NO \
    build

"$ROOT/scripts/native/verify-hybrid-island.sh" \
    "$ROOT/.build/native-ios/Build/Products/Debug-iphonesimulator/Silifield.app"
