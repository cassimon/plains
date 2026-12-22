#!/usr/bin/env bash

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
uv run --frozen mypy app
uv run --frozen ruff check app
uv run --frozen ruff format app --check
