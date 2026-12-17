#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
APP=${1:-"$ROOT/.build/native-ios/Build/Products/Debug-iphonesimulator/Silifield.app"}

if [ ! -d "$APP" ]; then
    echo "App bundle not found: $APP" >&2
    exit 2
fi

failed=0
allowed_webview="$ROOT/ios-native/Silifield/Features/Home/PlanetSceneView.swift"

# Route B allows exactly one WKWebView island. Other cross-platform UI runtimes
# remain forbidden.
webview_files=$(grep -RIlE 'import WebKit|WKWebView' \
    "$ROOT/ios-native/Silifield" "$ROOT/ios-native/Packages" \
    --include='*.swift' 2>/dev/null || true)
unexpected=$(printf '%s\n' "$webview_files" | sed '/^$/d' | grep -vxF "$allowed_webview" || true)
if [ -n "$unexpected" ]; then
    echo "WKWebView is only allowed in the PlanetSceneView island:" >&2
    printf '%s\n' "$unexpected" >&2
    failed=1
fi

if grep -RInE 'import[[:space:]]+(Capacitor|Cordova|Flutter)|FlutterViewController|CAPBridgeViewController|react-native' \
    "$ROOT/ios-native/Silifield" "$ROOT/ios-native/Packages" \
    --include='*.swift' >/dev/null 2>&1; then
    echo "Forbidden cross-platform runtime reference found in Swift sources." >&2
    failed=1
fi

if [ ! -f "$APP/WebPlanet/index.html" ]; then
    echo "WebPlanet/index.html is missing from the app bundle." >&2
    failed=1
fi

outside_web_assets=$(find "$APP" -type f \( \
    -name '*.html' -o -name '*.htm' -o -name '*.js' -o -name '*.mjs' \
    -o -name '*.css' -o -name '*.wasm' -o -name '*.js.map' \
    \) ! -path "$APP/WebPlanet/*" -print)
if [ -n "$outside_web_assets" ]; then
    echo "Web assets found outside WebPlanet:" >&2
    printf '%s\n' "$outside_web_assets" >&2
    failed=1
fi

linked=$(find "$APP" -type f \( -name 'Silifield' -o -name '*.dylib' \) -print0 \
    | xargs -0 -n1 otool -L 2>/dev/null || true)
if printf '%s\n' "$linked" | grep -Eq 'Capacitor|Cordova'; then
    echo "Forbidden Capacitor/Cordova framework linked:" >&2
    printf '%s\n' "$linked" | grep -E 'Capacitor|Cordova' >&2
    failed=1
fi

if [ "$failed" -ne 0 ]; then
    exit 1
fi

echo "Route B hybrid island check passed: native SwiftUI pages + one WKWebView WebPlanet island in $APP"
