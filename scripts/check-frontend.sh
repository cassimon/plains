#!/usr/bin/env bash

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../frontend"
if [[ "${1:-}" == "--types" ]]; then
    bunx --no-install tsc --noEmit -p tsconfig.json
    bunx --no-install tsc --noEmit -p tsconfig.build.json
    exit
fi

if [[ "$#" -eq 0 ]]; then
    echo "Usage: scripts/check-frontend.sh --types | frontend/path ..." >&2
    exit 2
fi

paths=()
for path in "$@"; do
    paths+=("${path#frontend/}")
done
bunx --no-install biome check --config-path=biome.json \
    --no-errors-on-unmatched --files-ignore-unknown=true "${paths[@]}"
