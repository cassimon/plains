# Operations, development and maintenance

This document covers running, developing, testing, backing up and extending Plains. It is a
reference; the safety rules in [AGENTS.md](../AGENTS.md) take precedence.

## Development

### Backend (from `backend/`)

```bash
uv sync                          # install dependencies
source .venv/bin/activate        # editors should use backend/.venv/bin/python
fastapi dev app/main.py          # local dev server (outside Docker)

bash ./scripts/test.sh           # full test suite with coverage
bash ./scripts/lint.sh           # canonical: mypy strict + Ruff check/format
uv run pytest tests/api/routes/test_users.py -x   # single test
```

### Frontend (from `frontend/`)

```bash
bun install
bun run dev                      # local dev server at http://localhost:5173
bun run lint                     # Biome check + autofix
bun run generate-client          # regenerate the OpenAPI client from openapi.json
bunx playwright test             # E2E tests (requires the Docker stack)
```

### Regenerate the API client

```bash
bash ./scripts/generate-client.sh   # from the repo root
```

### Pre-commit

```bash
cd backend && uv run prek install -f
uv run prek run --all-files
```

## Docker configuration

`compose.yml` defines the full stack (frontend, backend, db, adminer, mailcatcher, traefik).
Overrides specialize environments: `compose.prod.yml` (production), `compose.test.yml`
(integration tests — deterministic localhost ports, mock NOMAD, JWT test auth),
`compose.override.yml`, `compose.traefik.yml`, `compose.localproxy.yml`.

**Test-stack Traefik isolation.** `compose.yml` gives `frontend`, `backend` and `adminer`
Traefik routing labels keyed on the same `STACK_NAME`/`DOMAIN` as the normal stack. A test
stack built on top of `compose.yml` inherits those labels; if left enabled, a Traefik instance
running against the normal stack discovers the test containers through the identical routers
and tries to route to both at once, causing HTTP 504s and a blank frontend. `compose.test.yml`
therefore sets `traefik.enable: "false"` on those three services. Test containers remain
reachable through their direct localhost ports (`db` 5433, `backend` 8001, `frontend` 5174).
Keep this override in place when changing the test stack.

Durable named volumes:

| Volume | Contents |
|---|---|
| `app-db-data` | PostgreSQL data. |
| `source-files` | Original imported measurement bytes (`/var/lib/plains/source_files`). |
| `nomad-stash` | Temporary and failed-upload archives (`/var/lib/plains/nomad_stash`). |

The frontend image is a static nginx build with no hot reload. Rebuild it with
`docker compose up -d --build frontend` (this does not touch the database volume).

## Test isolation — protecting the database

The test suites run against the same Compose project and historically called `down -v`, which
wipes the `app-db-data` volume. The scripts now guard it:

- `scripts/db-backup.sh` `pg_dump`s the database and tars the durable volumes to `db_backups/`
  before any `down -v`, updating `db_backups/latest.*`.
- `scripts/db-restore.sh` drops and rebuilds the database and restores the volumes from that
  dump (invoked via a `trap … EXIT`, so it runs even when tests fail).

Safety rules:

- Never run `docker compose down -v` by hand without `bash scripts/db-backup.sh` first. To just
  stop the stack use `docker compose down` (no `-v`) or `docker compose stop`.
- Never run `pytest` directly against the dev stack: the session-scoped `db` fixture ends with
  `delete(User)`, and every table cascades from `user`, wiping all data. Use an isolated
  database instead (no migration needed — `init_db` creates the schema):

  ```bash
  docker compose exec -T db psql -U postgres -d postgres -c "CREATE DATABASE app_test;"
  cd backend && POSTGRES_DB=app_test uv run pytest tests/services/test_foo.py -q
  ```

- `db_backups/` is gitignored — never commit dumps.

## Backup and restore

`scripts/db-backup.sh` and `scripts/db-restore.sh` back up and restore **three** things together:
the PostgreSQL database, the `source-files` volume and the `nomad-stash` volume. A database dump
alone is insufficient — it would leave `imported_source_file` rows pointing at bytes that no
longer exist.

- Backup stops the app, `pg_dump`s the database, tars both volumes, and writes `latest.*`
  symlinks.
- Restore validates the complete matching set (present, non-empty, gzip/tar-readable) **before**
  anything destructive, stops the app, drops and recreates the database, then restores both
  volumes.

See the scripts themselves and [AGENTS.md](../AGENTS.md) for the full procedure.

## Database upgrade preflight (WO-FIX-02)

No real deployment upgrade was performed as part of WO-FIX-02. Obtain separate
authorization before writing to its database or running its startup DDL. The
following SQL is a read-only check for the database actually used by a deployment:

```sql
BEGIN READ ONLY;
SELECT current_database(), current_schema(), current_setting('search_path');
SELECT table_schema, table_name, column_name, data_type,
       character_maximum_length, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = current_schema()
  AND table_name = 'solutioncomponent'
ORDER BY ordinal_position;
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = current_schema() AND tablename = 'solutioncomponent';
SELECT conname, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conrelid = to_regclass('solutioncomponent');
ROLLBACK;
```

Expect `role` to be nullable `character varying(20)` and `amount_relative` to be
nullable `double precision`, both without a SQL default or their own index or
constraint. If either column is absent, the updated `init_db` adds it when the
authorized `prestart.sh`/`initial_data.py` path next runs. Both absent, either one
absent, and both already present are handled independently; existing rows,
identifiers, links and present metadata are retained. Missing metadata stays
`NULL`, not a guessed scientific value. `IF NOT EXISTS` does not validate or
correct incompatible definitions of already-present columns.

Before a future authorized rollout:

1. Identify the actual database, schema/search path, app revision and Compose
   deployment mode; check the rest of the required schema as well as these two
   columns. Do not infer the live schema from an Alembic revision stamp.
2. Plan and verify a recoverable, consistent backup of PostgreSQL, source files
   and NOMAD stash using the existing procedure. The backup script stops the app;
   running it on a real deployment is an operational action requiring approval.
3. Rehearse on an isolated copy of that deployment. WO-FIX-02 tests represent
   the older `solutioncomponent` shape; they do not certify every historical
   Plains schema or custom deployment.
4. Arrange a maintenance window: PostgreSQL `ALTER TABLE` takes a table lock and
   needs an appropriately privileged startup role. Run the existing prestart path
   once before serving traffic with the updated backend. Restarting Uvicorn alone
   does not run `init_db`; ensure the selected rollout actually executes prestart.
5. Repeat the read-only checks and verify materialization, recipe persistence and
   local NOMAD preparation. On failure, stop and investigate; do not reset data
   or run the historical Alembic chain as a recovery shortcut.

### Other historical schema gaps (detected, not fixed here)

Static comparison of models, historical revisions and startup DDL shows further
upgrade paths that are not covered by this fix:

- `a1c5f2e88b04` adds `measurementfile.illumination_intensity`; the model has it,
  but `init_db` has no corresponding `ADD COLUMN` for an existing table.
- `b8da39282770` adds `lab_material.component_cids`, solution batch fields
  (`lab_solution.inventory_label`, `total_volume_ml`, `source_recipe_id`), indexes,
  and widens `lab_solution.handling`. These changes are not replayed by startup
  DDL if those tables predate them.
- `c7e3b91a45d2` adds the material enrichment columns (formula, IUPAC name,
  SMILES/InChI, PubChem identity/sync fields and monoisotopic mass); `init_db`
  does not add them to an old `lab_material` table.
- Conversely, startup/model changes such as persistent device-group membership,
  trash restoration fields and imported-source/correction support are not fully
  represented in the historical Alembic chain.

These are confirmed gaps in the available upgrade mechanisms, not observations
that the live database is missing those fields. They require separate assessment
and authorization if the real schema is affected. No broader upgrade completeness
claim follows from the solution-component tests. Historical revision `651e3c027178`
also drops/recreates legacy tables: do not run `alembic upgrade head` blindly.

## Browser test reliability (WO-FIX-04)

Run the unit and browser suites separately; `bun test src/` runs the 250 frontend
unit tests, while `bunx playwright test` runs browser projects. Keep
`VITE_ENABLE_TEST_AUTH=true` scoped to browser builds; its hook expects `window`
and must not be inherited by Bun unit tests. From `frontend/`:

```bash
bun test src/
bunx tsc --noEmit -p tsconfig.build.json
bun run build
bunx playwright test plains-auth plains-pages plains-infinite-loops experiment-processing-times --project=chromium --workers=2 --retries=0
WALK_COUNT=8 WALK_STEPS=50 WALK_FOCUSED_REPEATS=1 SPAWN_ROUNDS=8 bunx playwright test plains-random-walk --project=chromium --retries=0
```

The GUI-only mocks acknowledge explicitly listed snapshot write endpoints; they
are not a persistence simulator. Specific reads are registered after the fallback
because Playwright dispatches the newest matching handler first. Unexpected API
requests receive HTTP 501 and fail the end-of-test assertion. Populated fixtures
use the backend's snake_case shape. Tests require successful auth/bulk calls,
hydrated entities and representative visible content. The old `/materials` and
`/solutions` URLs explicitly assert NotFound; they do not represent inventory
workflow coverage. Empty-state cases remain separate. The existing auth hook is
seeded before module boot: a setter in module memory alone does not survive a
full navigation or get saved by Playwright storageState.

For real browser tests, start an **isolated** stack using `compose.test.yml` and
a separate Compose project/volume (see the isolation rules above). Set the API
and frontend URLs to that stack, then run, for example:

```bash
PLAYWRIGHT_INTEGRATION=true API_BASE_URL=http://localhost:8001 FRONTEND_BASE_URL=http://localhost:5174 bunx playwright test auth.spec persistence.spec create-objects-loops.spec import-smoke.spec scientific-analysis.spec theme-consistency.spec --project=integration --retries=0
```

Global setup creates a synthetic user, performs one genuine backend login and
checks `/users/me` before sharing the JWT with workers. The fixture fails clearly
if global setup has not run. Integration runs use one worker and disable parallel
execution/retries: browser sessions sharing an account can otherwise race through
snapshot deletion reconciliation. The app's rate limiter and security controls
are unchanged. This exercises JWT authorization and the existing test-session
hook, not live Keycloak SSO. Restart the suite for a fresh test user/session; an
expired token should fail rather than be hidden by authentication retries.

Fixtures live in `tests/integration/fixtures/`; their README records provenance
and checks. No browser fixture requires `workbench/` or personal credentials.
The real import smoke test checks database measurements across reload, downloaded
original bytes and append identities/counts. NOMAD calls must remain mocked in
an isolated test stack. Do not point these commands at development/research data.

For reproducibility, copy the working tree without `.env*`, `workbench/`, auth
state or generated reports, install the locked dependencies, and use synthetic
settings/storage paths and an isolated PostgreSQL instance. Run the exact same
browser selection twice with `--retries=0`; report each run separately, including
failures/skips. A positive GUI smoke run is not evidence that every browser or
scientific workflow passed.

The external `webapp-testing` server harness can deadlock if an application's
logs fill an undrained subprocess pipe. When using that external tool, redirect
each server command's stdout/stderr to its own temporary file. Use dedicated,
strict ports and wait for one harness to exit before starting another: otherwise
Vite can move to a different port while readiness detects the previous server.
These are external execution issues; no application logging workaround is needed.

## Static checks (WO-FIX-05)

Install development dependencies from the workspace lockfile; `types-PyYAML` is
required for the YAML dumper and belongs to the backend development group. From
`backend/`, run the required static checks individually:

```bash
uv run --frozen mypy app
uv run --frozen ruff check app
uv run --frozen ruff format app --check
```

From `frontend/`, check both application-build scope and the complete project:

```bash
bunx tsc --noEmit -p tsconfig.build.json
bunx tsc --noEmit -p tsconfig.json
bun test src/
bun run build
bunx playwright test pdf-roundtrip --project=chromium --workers=1 --retries=0
```

The PDF browser tests import real source modules through absolute Vite URLs.
Keep those URLs in local variables inside `page.evaluate`, as in the existing
round-trip tests, and retain `typeof import("@/…")` for compile-time module types.
TypeScript resolves the alias to the real source; Vite serves the runtime URL.
Do not replace these imports with mocks or exclude the tests from type-checking.

The local model typing exceptions are deliberate and narrowly scoped: optional
PATCH fields widen required creation fields, and SQLModel 0.0.31 types `sa_type`
as a class even though its runtime accepts SQLAlchemy type instances. Retain the
timezone-enabled instances and the existing field contracts. The WO-FIX-05 report
records the specific exceptions and identical before/after OpenAPI and SQL schema
snapshots. No strictness setting or general exclusion was added.

### Approved checker policy (WO-CLOSE-01B)

**mypy strict is the canonical Python type checker.** Ruff remains the lint and
format reference. `backend/scripts/lint.sh` runs these three checks, from the
backend directory, regardless of the caller's working directory. mypy/Ruff
settings and both TypeScript configurations are unchanged.

`ty` remains installed and strict, but is experimental and separate:

```bash
bash backend/scripts/typecheck-experimental.sh
uv run --frozen prek run local-ty --hook-stage manual --all-files
```

Run those commands from the repository root. The experimental command preserves
ty's exit status: its 29 residual diagnostics are visible, not converted to a
success. WO-FIX-05 compared 54 diagnostics before with 29 after using the same
interpreter. Remaining categories concern SQLModel DateTime type instances,
authentication optional values, multipart annotations and heterogeneous NOMAD
dictionaries. That historical debt has not been corrected or hidden here.
The canonical lint script and normal pre-commit/CI stage do not run ty.

Pre-commit runs mypy with `backend/pyproject.toml` explicitly, Ruff in check mode,
and frontend Biome on the supplied changed files from the frontend directory.
It also type-checks the complete TypeScript project and the build project.
No rule set, strictness or file exclusion is relaxed. The SDK gate generates in
a temporary directory and compares all client files; stale output fails without
editing application code. Explicit SDK generation remains available through
`bash scripts/generate-client.sh`, without the old unrelated frontend-wide
autofix. Schema export uses synthetic local settings and does not run startup,
contact NOMAD or connect to a database.

The pre-commit CI uses Python 3.12 and uv 0.13.17, validates the lock, installs
frozen dependencies and invokes the locked prek version. The Docker build's
existing uv 0.9.26 also accepts the workspace lockfile (verified directly).
Compatibility checks do not imply that a Docker deployment was built or run.
See [CONSOLIDATION_CHECKPOINT.md](CONSOLIDATION_CHECKPOINT.md) for the approved
scope, verification results and remaining operational/scientific limits.

## Maintenance and extension

- **Data model**: models live in one file, `backend/app/models.py`. New columns on existing
  deployments must be added to the `init_db` block in `backend/app/core/db.py` (the schema is
  not managed by Alembic — see [ARCHITECTURE.md](ARCHITECTURE.md)).
- **Frontend routes**: file-based TanStack Router. After adding/moving a route, run
  `bun run generate-routes`. Route files are split into `*.page.tsx` (the component) and thin
  `_gui/*.tsx` wrappers.
- **API client**: `frontend/src/client/` is generated from `openapi.json`; regenerate with
  `scripts/generate-client.sh` rather than editing it.
- **PDF round-trip**: Process/Experiment PDFs embed a versioned JSON serialization. Bump
  `PDF_SCHEMA_VERSION` in `frontend/src/lib/pdfSchema.ts` whenever the serialized shape changes,
  and add a migration so older PDFs stay readable.
- **UI**: two systems coexist (Mantine in the scientific `_gui` area, shadcn/ui + Tailwind in
  `_layout`/auth). Follow [UI_GUIDELINES.md](UI_GUIDELINES.md) — do not mix them within a
  screen, and do not add new UI libraries.
- **React Strict Mode**: Mantine + Strict Mode can cause render loops. Follow the patterns in
  [AGENTS.md](../AGENTS.md) (stable ref callbacks, one-directional state sync).
- **Non-regression**: every change must preserve existing functionality and research data. See
  the non-regression policy in [AGENTS.md](../AGENTS.md) before implementing.
