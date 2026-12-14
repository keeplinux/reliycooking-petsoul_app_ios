#!/bin/sh
# 复用本项目的测试运行器身份。不会重签或覆盖用户的业务 App。
set -eu
: "${IOS_DEVICE_ID:?请指定 iPhone 真机}"
: "${IOS_DEVELOPMENT_TEAM:?请设置签名团队}"
dir=$(mktemp -d)
cp -R "$(dirname "$0")/ios/." "$dir/"
cd "$dir"
xcodegen generate --spec project.yml
for probe in live ready; do
  case "$probe" in
    live) method=testLive ;;
    ready) method=testReady ;;
  esac
  xcrun devicectl device process launch --device "$IOS_DEVICE_ID" \
    --payload-url "https://api.silifield.com/petsoul-stage/v1/$probe" com.apple.mobilesafari
  xcodebuild -project StageProbe.xcodeproj -scheme StageProbeTests \
    -destination "platform=iOS,id=$IOS_DEVICE_ID" -derivedDataPath "$dir/Derived" \
    DEVELOPMENT_TEAM="$IOS_DEVELOPMENT_TEAM" -allowProvisioningUpdates \
    "-only-testing:StageProbeTests/BrowserProbe/$method" test
done
