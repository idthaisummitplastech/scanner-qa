# Stage 2 QA — access foundation and account migration

Version 1.0 · verified 10 November 2026 (Asia/Jakarta) · status: implementation verified within approved scope; not applied to the application database.

## Results

**130/130 server tests across 31 files passed**, including real PostgreSQL integration. Seven browser scenarios passed against local API fixtures. Server/client builds and lint completed: server lint reports 89 `no-explicit-any` warnings in legacy tests and no errors; client lint has no errors or warnings. The client build warns about its 1,181.32 kB main bundle (348.75 kB gzip), which was not optimized in this stage.

Scope follows the [approval](approval.en.md), [spec](spec.id.md), and [technical plan](technical-plan.en.md). Final PRDs/flows/mockups were not updated. Stages 3–8 remain unimplemented. No dependencies were installed, files staged, commits created, deployments performed or changes merged.

## Databases and dry-run

| Target | Actions and results |
| --- | --- |
| Configured application database | Audit only inside `REPEATABLE READ READ ONLY`, with `transaction_read_only=on` verified; adapter rejects non-SELECT statements; ended with `ROLLBACK`. Migration 003 is not applied. Plan: ID 1 `admin` → Super Admin; ID 3 `operator` → Operator Migrasi; unknown/empty roles: 0. No DDL/DML, tests or mapping applied here. |
| Dedicated `system_qgate_stage2_404d035abd_test` database | All PostgreSQL tests; access suite and capture use unique schemas. Five-account fixture: 1 admin, 2 operators, 1 `old-custom`, 1 empty role. Unknowns retain null role_id. Apply/repeat: 5 roles, 13 menus, 5 accounts, no duplicates. Rollback passed. Every legacy field matches before/after dry-run, apply and rollback. Test database removed after verification. |

Separate evidence: [actual-account audit](migration-readonly-results.json), [migration fixture](migration-fixture-results.json). The fixture snapshot hash proves consistency within a run; seed timestamps make hashes differ between runs. Report artifacts contain no passwords or MFA secrets.

## Acceptance coverage

| ID | Verification | Evidence / boundary |
| --- | --- | --- |
| AC01 | Exact mapping, unknowns unchanged, legacy fields preserved | `access_migration.integration.test.ts`; fixture capture and read-only audit. |
| AC02 | Idempotent seeding/apply, concurrent apply, checksums/name conflicts, administrator choices preserved | Real integration; non-Super Admin choices are not reset. Super Admin always receives every catalog grant as specified. |
| AC03 | Safe rollback, refusal after changes, no snapshot/writer race | Integration; concurrent writer receives PostgreSQL `55P03` while rollback holds locks. |
| AC04 | Old JWTs provide identity only; permissions, workstation, status and password flags come from DB | `access_auth.test.ts`; DB failure → 503, inactive accounts/roles denied, MFA-pending is not a full session. Login does not disclose account status before verifying the password. |
| AC05 | Own-workstation scope, cross-workstation all access, permission-controlled exports | Own/all, missing assignment, forged filter and both export endpoint tests; Supervisor browser filters another workstation and requests export. |
| AC06 | First available landing, profile fallback, denied menus/direct URLs | Unit/integration and browser: password/MFA, no menus, forced password change, disabled login, Supervisor menus, logo and denied direct `/users`. |
| AC07 | Independent Employee ID/workstation flags; legacy writer preserves migrated role | Integration varies both flags; name-only editing does not demote Operator Migrasi. Full dynamic role/permission UI remains Stage 3. |
| AC08 | Account-manager limits and last administrator | Limited manager cannot create/promote or edit/reset-password/reset-MFA/delete higher-permission accounts; DB snapshot unchanged. Trigger prevents deactivation/demotion/deletion of the last role administrator, including concurrent demotions. Guards for role-configuration changes themselves await Stage 3 endpoints. |
| AC09 | Old password template rejected without saving uploads | Template/import return 409 `template_migration_required` before parsing/upload. Replacement remains unavailable. |
| AC10 | Existing feature preservation | All available regressions pass: scanner, signed streaming/Range, uploads/videos, dashboard, workstations, MFA/passwords and lockouts. This is not UAT of every feature against production data/devices. |
| AC11 | Duplicate login and responsive profile | Single pending-request guard; two rapid browser submits send one request. Profile visually checked at 1440×1000 and 390×1000; no body overflow; profile navbar has a keyboard-accessible horizontal region. |

Browser checks serve the actual React build from a localhost static server on a random port and intercept every `/api/` request. No application backend or production scanner camera was used. [Browser results](qa/ui-verification.json), [desktop](qa/profile-1440.png), [mobile](qa/profile-390.png). No page errors or unexpected fixture API requests.

## Commands executed

- `npm --prefix server run build` — passed.
- `npm --prefix server run lint` — passed, 0 errors / 89 warnings.
- `npm --prefix client run build` — passed, including TypeScript; bundle-size warning above.
- `npm --prefix client run lint` — passed, 0 errors / 0 warnings.
- `vitest run` through the installed CLI, absolute server config/root and JSON reporter, with `NODE_ENV=test`, `TEST_DATABASE_URL` and `UPLOAD_DIR` set by a temporary helper to the test target — 31 files, 130 passed, 0 failed, 0 skipped. [Machine summary](verification-results.json) retains suite names and durations.
- CLI `tsx server/scripts/migrations/run.ts dry-run` with test-only `MIGRATION_DATABASE_URL` — passed, empty mapping in the public test schema. Apply/down and concurrency exercise the same runner function in fixture schemas.
- `node client/scripts/access-smoke.cjs`, using existing installations via `PLAYWRIGHT_MODULE` and `BROWSER_PATH` — 7 scenarios passed. Repeat instructions are in [operations](operations.en.md).
- `git diff --check`, protected-file SHA-256, Git index inspection and `git check-ignore` — final evidence in `verification-results.json`.

## Review results and limitations

Three independent reviews are triaged in the [spec](spec.id.md). Supervisor scope, navigation, account takeover, login enumeration, rejected-template uploads, rollback race, migration preflight and verification gaps were fixed. The localization finding was rejected because the main prompt explicitly requires Indonesian for new UI. The specified Super Admin seeding contract is preserved.

The existing User Management form still uses legacy role choices and display validation. The server already checks both role flags from the database. Dynamic UI alignment, user-list pagination, role/audit management endpoints and password-free imports belong to Stage 3; do not manually change role policies through SQL for operational use before those screens/guards are ready. The existing user list was not paginated in this stage.

The ≤1-second login target, representative-load p95, large data volumes, hosting limits and production concurrency were not measured. Browser fixture timings are not evidence of actual API latency. Device-scanner UAT, real-data UAT, all legacy screens on mobile, whole-application keyboard coverage and Stage 4–8 scenarios were not run.

`server/src/routes/videos.ts` remains exactly as at session start: SHA-256 `b516519100acf523e3a107325a379e8aa70446df32df5d9367fba257d22b2b05`, user diff 2 additions/2 deletions, unstaged. Public scanner and signed-streaming exceptions remain; per-request permission claims do not imply changes to that excluded streaming path.

## Files and cleanup

The complete new/changed-file list is in `verification-results.json`. Main groups: `server/src/access/`, SQL/runner `server/scripts/migrations/003_*` and `run.ts`, auth/config/DB/logs/users, two new access suites and legacy test fixtures/mocks; frontend App/AuthContext/Sidebar/Navbar/Login/LogsPage/types/Profile, browser script and package scripts; Stage 2 EN/ID documentation.

Scratch helpers, trial JSON reports, test uploads, the task-owned preview and test database were cleaned up. QA screenshots and verification summaries are intentionally retained as evidence. Standard build outputs remain ignored. User files and shared workflow caches were preserved. Further stages await user approval.
