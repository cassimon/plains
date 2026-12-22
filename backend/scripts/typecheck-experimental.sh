#!/usr/bin/env bash

# Diagnostic only: a nonzero result is reported, not part of the canonical gate.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
exec uv run --frozen ty check app "$@"
