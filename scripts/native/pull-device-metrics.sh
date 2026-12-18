#!/bin/sh
# Pull the DEBUG planet metrics file that -planet-metrics writes into the
# app's Documents directory from a paired iPhone.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
OUT="$ROOT/.build/device-metrics/planet-metrics.jsonl"
DEVICE=${1:-${IOS_DEVICE_ID:-}}

if [ -z "$DEVICE" ]; then
    echo "pull-device-metrics: device identifier is required (argument or IOS_DEVICE_ID)" >&2
    exit 1
fi

mkdir -p "$(dirname "$OUT")"
xcrun devicectl device copy from \
    --device "$DEVICE" \
    --domain-type appDataContainer \
    --domain-identifier com.pawlink.silifield.dev \
    --source Documents/planet-metrics.jsonl \
    --destination "$OUT"

echo "Device metrics copied to $OUT"
