# Plains — final baseline checkpoint (WO-CLOSE-01B)

The user approved WO-FIX-01–05, WO-CLOSE-01 and the checker policy on
22 December 2026. Parent baseline: `4a6d753ee945b483eb006cdb595e4df80efdf08f`.
The resulting atomic commit is identified by Git history, not a self-referencing
hash in this document. This is a source checkpoint, not a deployment approval.

## Consolidated changes

- Solute volume in mol uses `n [mol] × M [g/mol] / density [g/mL]`. Existing
  mixing assumptions and stored inputs are preserved; derived displays can change.
- Startup adds the missing nullable `solutioncomponent.role` and
  `amount_relative` independently, without guessing historical metadata.
- New NOMAD ZIPs use atomic exclusive allocation, with unique paths and cleanup
  confined to the creating request. Existing archive updates remain distinct.
- Browser tests verify real route use and populated data, reject unexpected API
  requests and JS errors, use a versionable synthetic ZIP and reuse one genuine
  test JWT per serial integration run. The application rate limit is unchanged.
- mypy/Ruff and full TypeScript debt from the recovery scope is addressed.
  The specific SQLModel typing exceptions and unchanged API/DDL evidence are
  documented in [WO_FIX_05_REPORT.md](WO_FIX_05_REPORT.md).
- mypy strict is canonical; ty is a separate manual diagnostic. CI and normal
  pre-commit use the canonical policy. Ruff/TypeScript rules are unchanged.
- The user separately authorized regeneration of only `schemas.gen.ts`,
  `sdk.gen.ts` and `types.gen.ts`: the existing SDK hook revealed older generated
  output missing APIs already present before this cycle. No endpoint, mapping,
  persistence or UI implementation is changed by that regeneration.

## Verification

Verification completed on the checkpoint sources in an isolated copy without
workbench or personal environment files. No real data or NOMAD instance was used.

| Gate / selection | Result |
| --- | --- |
| Canonical backend lint: strict mypy, Ruff check, Ruff format | PASS, 45 application files |
| Complete TypeScript and build TypeScript | PASS |
| Biome on changed frontend files | PASS |
| All applicable pre-commit checks, including generated SDK comparison | PASS |
| Frozen dependencies and lock validation with CI uv 0.13.17 | PASS |
| Lock check and frozen runtime export with Docker uv 0.9.26 | PASS |
| Complete backend non-integration suite | 664 passed, 8 warnings |
| Complete frontend unit suite | 250 passed |
| GUI and real-module PDF selection | 49 passed, including setup |
| Isolated real-backend browser selection | 16 passed, no retries, one login, zero HTTP 429 |
| Frontend build | PASS; existing large-chunk warning |
| Experimental ty command and manual hook | 29 diagnostics, nonzero exit preserved; separate from canonical gates |

Pre-commit is installed and executes again on the staged checkpoint at commit;
no hook is bypassed. The release-date hook has no matching changed file in this
checkpoint. The generated SDK gate runs read-only in a temporary directory, using
the existing generator configuration. Blank-line whitespace emitted by the
legacy generator is normalized as part of generation, with unchanged TypeScript
tokens. The CI configuration was inspected and its tool commands exercised
locally; no remote CI, push or deployment was triggered.

Historical detailed evidence: [recovery](PROJECT_RECOVERY_REPORT.md),
[WO-FIX-04](WO_FIX_04_REPORT.md), [WO-FIX-05](WO_FIX_05_REPORT.md).
Those are dated reports: their earlier open issues and gate descriptions are
superseded by the completed fixes and current checker policy where stated here.
`workbench/` is deliberately local and ignored by Git; no build, test, gate or
versioned-document prerequisite depends on that directory. Its historical
sources are referenced as local material rather than required links.

## Residual issues — no new work authorized

1. Other model/startup/Alembic differences remain; the two-column startup fix is
   not a general schema reconciler. Inspect a real schema only within a future
   approved plan; do not run the historical Alembic chain blindly.
2. Concurrent sessions still lack global optimistic revision control. Serial
   browser tests prevent test interference, not all collaboration conflicts.
3. Concurrent append/metadata replacement of the same existing NOMAD archive is
   not serialized. Unique creation does not supply update locking or merging.
4. Low-level scientific converters still permit some negative/non-finite inputs;
   a scientific validation contract requires its own approved scope.
5. ty retains its 29 experimental diagnostics and is not certified clean.
6. Real NOMAD parser/plugin/schema/deposition validation has not been performed;
   local preparation and mocks do not prove live interoperability.
7. Experimental research datasets have not been revalidated in this cycle.

No push, deployment, real migration or real NOMAD upload is authorized by this
checkpoint. Existing research data and local workbench material are preserved.
