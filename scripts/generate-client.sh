#!/usr/bin/env bash

# Generation is explicit; the pre-commit gate checks in a temporary directory.
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mode="${1:-}"
if [[ -n "$mode" && "$mode" != "--check" ]]; then
    echo "Usage: scripts/generate-client.sh [--check]" >&2
    exit 2
fi
client_tmp="$(mktemp -d)"
trap 'rm -rf -- "$client_tmp"' EXIT
export PLAINS_CLIENT_ROOT="$project_root" PLAINS_CLIENT_TMP="$client_tmp"

# Import only the schema, with synthetic settings and no personal .env/auth file.
# FastAPI startup/init_db is not executed and no DB/service is contacted.
uv run --frozen --project "$project_root" --package app python - <<'PY'
import json
import os
import sys
from pathlib import Path

root = Path(os.environ["PLAINS_CLIENT_ROOT"])
tmp = Path(os.environ["PLAINS_CLIENT_TMP"])
(tmp / "backend").mkdir()
os.chdir(tmp / "backend")
os.environ.clear()
os.environ.update(
    PROJECT_NAME="Plains",
    ENVIRONMENT="local",
    SECRET_KEY="synthetic-schema-export-secret-not-for-deployment",
    POSTGRES_SERVER="127.0.0.1",
    POSTGRES_PORT="9",
    POSTGRES_USER="schema_export",
    POSTGRES_PASSWORD="synthetic-only",
    POSTGRES_DB="schema_export",
    FIRST_SUPERUSER="schema-export@example.com",
    FIRST_SUPERUSER_PASSWORD="SchemaExportSyntheticOnly1!",
    NOMAD_AUTH_FILE=str(tmp / "no-credentials"),
    NOMAD_OAUTH_ENABLED="false",
    NOMAD_MOCK_MODE="true",
    SOURCE_STORAGE_DIR=str(tmp / "sources"),
    NOMAD_STASH_DIR=str(tmp / "stash"),
)
sys.path.insert(0, str(root / "backend"))
from app.main import app

(tmp / "openapi.json").write_text(json.dumps(app.openapi()), encoding="utf-8")
PY

generate_client() {
    (
        cd "$1"
        bun run generate-client
        # openapi-ts 0.73 emits spaces on blank lines; normalize generated output.
        bun -e 'const p = "src/client/sdk.gen.ts"; const f = Bun.file(p); await Bun.write(p, (await f.text()).replace(/^[\t ]+$/gm, ""))'
    )
}

if [[ "$mode" == "--check" ]]; then
    mkdir "$client_tmp/frontend"
    cp "$project_root/frontend/package.json" "$project_root/frontend/openapi-ts.config.ts" "$client_tmp/frontend/"
    cp "$client_tmp/openapi.json" "$client_tmp/frontend/openapi.json"
    ln -s "$project_root/node_modules" "$client_tmp/frontend/node_modules"
    generate_client "$client_tmp/frontend"
    if ! diff -qr "$project_root/frontend/src/client" "$client_tmp/frontend/src/client"; then
        echo "Generated SDK differs. Review and explicitly run scripts/generate-client.sh; the check did not modify application files." >&2
        exit 1
    fi
else
    cp "$client_tmp/openapi.json" "$project_root/frontend/openapi.json"
    generate_client "$project_root/frontend"
fi
