#!/bin/sh
# Rebuild the Route B web island from this worktree's own web source, then
# replace ios-native/WebPlanet. SILIFIELD_NATIVE_HOME selects the dedicated
# 3D-home HTML entry (native-home.html) so the bundle doesn't include the
# full web app's other pages. The lockfile pins the dependency graph; Vite
# produces deterministic hashed asset names for the same inputs.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
BUILD="$ROOT/.build/web-island-build"
DEST="$ROOT/ios-native/WebPlanet"

if [ ! -d "$ROOT/node_modules" ]; then
    (cd "$ROOT" && npm ci --no-audit --no-fund)
fi

rm -rf "$BUILD"
(
    cd "$ROOT"
    npx --no-install tsc -b
    SILIFIELD_NATIVE_HOME=1 npx --no-install vite build --outDir "$BUILD" --emptyOutDir
)

if [ -f "$BUILD/native-home.html" ]; then
    mv "$BUILD/native-home.html" "$BUILD/index.html"
fi

if [ -f "$BUILD/native-studio.html" ]; then
    mv "$BUILD/native-studio.html" "$BUILD/studio.html"
fi

if [ -f "$BUILD/native-water-preview.html" ]; then
    mv "$BUILD/native-water-preview.html" "$BUILD/water-preview.html"
fi

# The dedicated 3D entries never play intro clips; drop unused directories
# when no built entry file references them.
prune_unreferenced() {
    dir=$1
    if [ ! -d "$BUILD/$dir" ]; then
        return
    fi
    if grep -Rqs -- "$dir/" "$BUILD/index.html" "$BUILD/studio.html" "$BUILD/water-preview.html" "$BUILD/assets" 2>/dev/null; then
        echo "build-web-island: keeping $dir (referenced by the island)"
        return
    fi
    rm -rf "$BUILD/$dir"
    echo "build-web-island: pruned unreferenced $dir"
}

prune_unreferenced clips

rsync -a --delete "$BUILD/" "$DEST/"
echo "WebPlanet rebuilt: $DEST"
