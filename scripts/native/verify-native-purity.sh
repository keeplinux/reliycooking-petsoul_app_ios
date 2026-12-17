#!/bin/sh
# Route A historical gate. The current route B build uses
# verify-hybrid-island.sh instead of this script.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
APP=${1:-"$ROOT/.build/native-ios/Build/Products/Debug-iphonesimulator/Silifield.app"}

if [ ! -d "$APP" ]; then
    echo "App bundle not found: $APP" >&2
    exit 2
fi

failed=0

if grep -RInE 'import[[:space:]]+(WebKit|Capacitor)|WKWebView|UIWebView|react-native|FlutterViewController' \
    "$ROOT/ios-native/Silifield" "$ROOT/ios-native/Packages" \
    --include='*.swift' >/dev/null 2>&1; then
    echo "Forbidden web or cross-platform runtime reference found in Swift sources." >&2
    grep -RInE 'import[[:space:]]+(WebKit|Capacitor)|WKWebView|UIWebView|react-native|FlutterViewController' \
        "$ROOT/ios-native/Silifield" "$ROOT/ios-native/Packages" \
        --include='*.swift' >&2 || true
    failed=1
fi

forbidden_files=$(find "$APP" -type f \( \
    -name '*.html' -o -name '*.htm' -o -name '*.js' -o -name '*.mjs' \
    -o -name '*.css' -o -name '*.wasm' -o -name '*.js.map' \
    \) -print)
if [ -n "$forbidden_files" ]; then
    echo "Forbidden web assets found in the app bundle:" >&2
    printf '%s\n' "$forbidden_files" >&2
    failed=1
fi

linked=$(find "$APP" -type f \( -name 'Silifield' -o -name '*.dylib' \) -print0 \
    | xargs -0 -n1 otool -L 2>/dev/null || true)
if printf '%s\n' "$linked" | grep -Eq 'WebKit|Capacitor|Cordova'; then
    echo "Forbidden framework linked:" >&2
    printf '%s\n' "$linked" | grep -E 'WebKit|Capacitor|Cordova' >&2
    failed=1
fi

all_strings=$(find "$APP" -type f \( -name 'Silifield' -o -name '*.dylib' \) -print0 \
    | xargs -0 -n1 strings 2>/dev/null || true)
if printf '%s\n' "$all_strings" | grep -Eq 'WKWebView|UIWebView|CAPBridgeViewController'; then
    echo "Forbidden WebView class reference found in the app binary." >&2
    failed=1
fi

if [ "$failed" -ne 0 ]; then
    exit 1
fi

echo "Native purity check passed: no WebView, WebKit, Capacitor or web page assets in $APP"
