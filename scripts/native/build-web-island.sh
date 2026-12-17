#!/bin/sh
# Rebuild the Route B web island from this worktree's own web source, then
# replace ios-native/WebPlanet. The lockfile pins the dependency graph; Vite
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
    npx --no-install vite build --outDir "$BUILD" --emptyOutDir
)

rsync -a --delete "$BUILD/" "$DEST/"
echo "WebPlanet rebuilt: $DEST"
