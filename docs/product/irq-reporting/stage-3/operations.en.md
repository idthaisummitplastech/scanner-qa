# Stage 3 operations

Version1.0 · 11 November2026 · implementation/verification complete within Stage3. No application-database apply during this task. [Approval](approval.en.md) · [QA](qa-report.en.md).

## Migration004

Prerequisites: legacy schema and reviewed migration003. Do not execute003/004 SQL separately in a query editor: runners track checksums/history and execute transactions. SQL003 remains unchanged. Runner004 adds import-operation receipts, case-insensitive unique username/email/Employee ID indexes and activates role.manage. user.manage remains active; inspection/master screens stay unavailable.

Use the complete release checkout with the already-declared `tsx` dependency, server source and SQL (dist alone is insufficient for this npm command). From repository-root PowerShell, supply the target through secret management:

```powershell
$env:MIGRATION_DATABASE_URL = '<authorized-target-PostgreSQL-URL>'
npm.cmd --prefix server run access:administration:migrate -- dry-run
```

Dry-run only reads. Before a local/production apply that you run yourself, ensure a backup, matching003 and no identifiers duplicated by case alone. Stop writers for maintenance. After reviewing dry-run:

```powershell
npm.cmd --prefix server run access:administration:migrate -- apply
```

Repeated apply is safe for the same migration. Reapplying003 is unnecessary for Stage3 menu activation. After004, activate the new server/client build and restart under the existing service setup. Never run the new build against an unprepared schema. The runner does not automatically read `.env` or fall back to `DATABASE_URL`.

Read-only verification queries on the same target:

```sql
SELECT id, applied_at FROM qgate_schema_migrations ORDER BY id;
SELECT key, route, is_available FROM menu_registry ORDER BY sort_order,key;
SELECT u.id,u.username,u.is_active,r.name AS role_name
FROM users u LEFT JOIN roles r ON r.id=u.role_id ORDER BY u.id;
```

Rollback is not a routine post-apply step. Use only with a matching application-build rollback plan:

```powershell
npm.cmd --prefix server run access:administration:migrate -- down
```

Down refuses to discard used import evidence/configuration when import operations or role/user actions exist. Do not delete audits/history to force rollback. Export/reconcile changes first. Production is untested; schedule maintenance and verify actual outcomes.

## Running locally

`server/.env` continues pointing to the migrated local application database. Keep app and test terminals separate:

```powershell
$env:NODE_ENV = 'development'
$env:PORT = '5001'
npm.cmd run dev
```

Open `http://localhost:3010/login`; frontend proxies APIs to5001. Existing admin credentials/MFA remain; there is no automatic reset. Super Admin sees Role Management alongside six legacy menus. User Management stays `/users`, Role Management is `/roles`; forbidden URLs lead to `/access-denied`, APIs return403.

## Roles, users and imports

Roles: list → add/edit/copy → grouped permissions, both account policies, areas and menus → preview/warnings → save. New active roles immediately appear in user forms and subsequent template downloads. Inactive roles cannot be assigned; existing assignments remain labelled. Built-in/assigned roles cannot be deleted; invariants protect the last administrator.

Users: extend the existing page/modals with role_id/active status and policy validation. `user.manage` controls CRUD/reset; `user.import` controls template/preview/commit. The user.manage menu supports import-only access without granting CRUD. Server checks menus/permissions; sessions refresh on navigation/focus/reload without relogin.

Imports: download latest template → fill Users sheet → upload xlsx≤5MB/2000rows → review per-row status → select ready rows → confirm. Never put passwords in Excel. Roles match current active DB names after trimming/case normalization; stale templates warn. Duplicate username/email/Employee ID, formulas/dangerous prefixes, inactive roles and missing policy fields are rejected. Random imported passwords appear once; retain them under your internal process, not in QA screenshots or audits.

If commit response is lost, reconcile/retry with the same operation identity. Completed receipts do not replay passwords. Do not create a new operation merely because of timeout; inspect status/accounts first. If credentials were not received, use authorized password reset, not a second account.

Inspection-only roles such as Operator Assembly save scope/menu choices but land on Profile while inspection screens remain unavailable. This is the Stage3 boundary; do not enable inspection via SQL before the screens exist.

## Separate tests

Use a new dedicated database ending `_test`, never the application URL. Test terminals need `NODE_ENV=test`, `TEST_DATABASE_URL`, test-only `JWT_SECRET`/`STREAM_SECRET`, a valid test `DEFAULT_USER_PASSWORD`, and a test `UPLOAD_DIR`. Integration suites create unique schemas; legacy BUG05 uses the public test schema. Do not accidentally run the interactive application under the test terminal environment.

```powershell
npm.cmd --prefix server test
npm.cmd --prefix server run build
npm.cmd --prefix server run lint
npm.cmd --prefix client run build
npm.cmd --prefix client run lint
```

Without TEST_DATABASE_URL PostgreSQL tests are skipped, not fully verified. QA records commands actually run and browser scenarios. The task helper/dedicated DB are cleaned up afterward and are not operational deliverables.

Verified11 November2026:151/151 tests,13 fixture-browser scenarios and10 real-backend browser steps passed. Recovery retains per-actor ID and signed preview payload in sessionStorage, never passwords. Archive5MB/24MB-expanded and XML-node limits precede parsing. Dry-run004 reports CI identifier conflicts; stop apply when ready=false.
