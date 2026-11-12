# Stage 2 operations: access foundation

Version 1.0 · 9 November 2026; verified 10 November 2026 · status: implementation complete within Stage 2 scope; not applied to the application database.

## Running

The explicit runner is `server/scripts/migrations/run.ts`, with cohesive implementation in `server/src/access/`. No dependencies were added. The runner does not read `.env`, use `DATABASE_URL`, call `initDb`, or run automatically at startup. Existing deployments must have the legacy schema from `initDb` (including legacy migrations001/002) before migration003. Legacy startup initialization is preserved.

Set `MIGRATION_DATABASE_URL` through secret management to an authorized target, then run from the repository root:

```text
npm --prefix server run access:migrate -- dry-run
npm --prefix server run access:migrate -- apply
npm --prefix server run access:migrate -- down
```

Only dry-run is read-only. Apply/down above are operating instructions; the application database was not migrated or modified during this task. Apply again for idempotent reseeding. Audit and back up the actual target before rollout under operational procedures. Do not alter checksums/history to disguise changed migrations.

Action boundary: the application database was read only for the dry-run audit inside a PostgreSQL read-only transaction, without apply/down or any changes. Actual result: 1 admin → Super Admin, 1 operator → Operator Migrasi, 0 unknown/empty roles; see [evidence](migration-readonly-results.json). All apply/down/tests ran exclusively against the test database.

The new application version requires migration 003 before serving login/protected requests. A future authorized rollout must ensure the legacy bootstrap exists, run dry-run and reconcile unknowns, apply 003, then activate the new build. Do not activate the new build against an unmigrated schema. Schema rollback must also be paired with restoring the previous build; the runner does not switch application versions.

## Behavior

- Dry-run sends SELECT statements only and reports pending account mappings and unknown roles; it creates no history or schema.
- Dry-run checks installed migration checksums, built-in name collisions and access tables without history; conflicts fail before apply. Checksums protect SQL up/down while catalog seeding can evolve under the Super Admin contract.
- Apply uses a transaction, advisory lock, SQL up/down checksum and history. Seeding preserves existing role menu/permission choices. Super Admin receives every code-defined grant/menu. Menus removed from the catalog are deactivated.
- Legacy admins map to Super Admin; legacy operators map to Operator Migrasi. Unknown/empty roles remain unmapped for administrator reconciliation in a later stage. All legacy fields, including password, MFA, IDs, plant, workstation and role text, remain intact.
- New operators created through the legacy writer map to Operator. Editing with unchanged legacy role text preserves the existing role_id; an actual legacy role change updates both fields. Employee ID and workstation policies come from the role independently. Create/role changes or bound-workstation changes require an active workstation; incomplete legacy accounts can still log in or have their names edited.
- Every protected request reads current user/role status, permissions, menus, workstation and password-change flags from the DB. Access-DB failure denies access. MFA-pending JWTs cannot become full sessions.
- Own-log access forces the assigned workstation; no assignment returns empty results. All-log access spans workstations. Export requires scan_logs.export. Log lists default to20 rows, maximum100 (authorized export mode10000), ordered deterministically by timestamp andID.
- Landing selects the first available menu or /profile. Mandatory password changes always land on protected /profile until completed. Later-stage screens are registered but unavailable. The new profile uses Indonesian as approved; localization of the entire application was not expanded.
- Retired password-bearing templates and their download return409 template_migration_required. The replacement UI/import workflow remains Stage3.
- Account managers cannot edit/reset credentials/MFA/delete accounts with higher permissions. A DB trigger protects the last active role administrator during account assignment/status changes or deletion; role-configuration UI/guards remain Stage 3.

## Rollback

Down removes foundation003 only if the access configuration, account assignments/status and audit snapshot have not changed since initial apply. Changes cause an explicit refusal. Export and reconcile them using a reviewed rollback plan; there is no automatic force/drop. Password/MFA are not dropped columns. The history table remains, with the003 row removed after successful rollback.

Down holds table locks from snapshot validation through commit. Schedule maintenance for large datasets because writers may wait. Production duration/locking has not been measured; rollback refuses new configuration changes and has no force mode.

## Safe verification

Unit tests use repository/pool mocks; test configuration never selects the application DATABASE_URL. PostgreSQL integration requires TEST_DATABASE_URL ending in _test, rechecks current_database(), and uses a unique schema cleaned up after the suite.

```text
npm --prefix server test
npm --prefix server run build
npm --prefix server run lint
npm --prefix client run build
npm --prefix client run lint
```

Without TEST_DATABASE_URL, PostgreSQL integration is skipped and the inert test fallback uses port1. See [QA](qa-report.en.md) and [fixture results](migration-fixture-results.json). Never use application credentials as the test target.

Use a separate database with appropriately authorized test credentials. Set `NODE_ENV=test`, `TEST_DATABASE_URL` to a database ending in `_test`, test `JWT_SECRET`/`STREAM_SECRET`, a valid test `DEFAULT_USER_PASSWORD`, and `UPLOAD_DIR` to a test directory. The new suite creates unique schemas; legacy BUG-05 uses the target test database's public schema. Never point to application uploads.

Browser smoke checks use a static build and API fixtures, with no backend or database. Use an existing Playwright installation; nothing is installed automatically:

```powershell
# Supply paths for an existing local installation.
$env:PLAYWRIGHT_MODULE = '<playwright-module-path>'
$env:BROWSER_PATH = '<chromium-browser-path>'
$env:UI_QA_OUTPUT = '<QA-output-directory>'
npm --prefix client run build
npm --prefix client run test:access:ui
```

The script serves localhost on a random port, intercepts every API request and closes the browser/server on completion. JSON results and screenshots go to `UI_QA_OUTPUT` (default `tmp/access-ui`). Seven scenarios cover password/MFA, profile fallback, forced-password, inactive login, Supervisor access, denied URLs and duplicate login submits. The mobile profile has a dedicated horizontal navigation region with keyboard focus.
