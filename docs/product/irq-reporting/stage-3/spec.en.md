---
title: 'Stage 3: dynamic role, account and menu administration'
type: feature
created: '2026-11-11'
status: done
route: dispatch
baseline_commit: f6ce656cc193765934011ef6ce4b312748824900
context:
  - 'C:/Users/user/Downloads/prompt_fitur_form_role_dashboard_fix.md'
  - 'C:/Users/user/Downloads/qa request/qa new/PROMPT_CODEX_00_UTAMA.md'
  - 'C:/Users/user/Downloads/qa request/qa new/PRD.md'
  - 'C:/Users/user/Downloads/qa request/qa new/mockup.html'
  - 'C:/Users/user/Downloads/qa request/qa new/mockup.css'
---

<frozen-after-approval reason="User accepted Stage2 and explicitly authorized Stage3 only on10 November2026; resumed11 November">

## Intent

Implement final detail3.4–3.8: dynamic Role Management, extend existing User Management, password-free Excel preview/import, current-DB permission guards and server-driven menus. Preserve legacy features and deliver tests2a/2b plus Operator Assembly through login. Stop after Stage3 report.

## Boundaries & Constraints

Single requirePermission guard per action; permissions read from DB every protected request. Active role_id and independent workstation_bound/requires_employee_id policies; paginated growing lists default20/max100. Transactional audit for role/user/import without secrets; anti-lockout/escalation including concurrent changes. New UI Indonesian per explicit main prompt, styled with existing React/Tailwind dark/teal design; preserve unrelated English UI. Enable only Role/User management; inspection/master screens remain unavailable. Never edit/stage server/src/routes/videos.ts, change public scan API/signed streaming, mutate original database, deploy/commit, or update final PRD/flow/mockups. Use separate test DB/uploads for all verification.

## I/O & Edge-Case Matrix

| Scenario | Expected |
| --- | --- |
| Add/edit/copy/deactivate/delete role | Grouped permissions, menu tree+sidebar preview, area references, both policy flags. Active roles immediately selectable; inactive assigned role visible but user must select active when saving. Assigned/system role deletion rejected. |
| Menu without permission/no menus | Warning with auto-select permission offer; server rejects inconsistent selection; no-menu allowed with warning/profile fallback. Parent visibility follows children. |
| Permission/menu changes | DB enforcement immediately; navigation/focus/refresh updates session menus without relogin. API403; frontend dedicated Tidak punya akses. |
| Last manager/Super Admin or escalation | Serialized rejection before commit; retain usable active role.manage role+menu/account, last SA, immutable SA grants. Actor cannot grant broader permissions or area scopes or alter higher accounts. |
| Workbook/template preview | Generated per request, hidden roles sheet and named range (>60 roles), Stop validation rows2–2001, instructions and hidden version/catalog hash. xlsx only≤5MB/2000 rows; old password templates rejected. Formula/dangerous text prefixes rejected; stale catalog warning; row errors for role/policy/email/duplicate username,email,employeeID. Preview performs no writes. |
| Commit/retry | Revalidate actor, selected rows, roles and duplicates; one transaction. Stable operation identity and DB receipt prevent duplicates and expose uncertain status. Strong random temporary passwords returned once only; persist hashes, force first-login change; never audit/log passwords or replay secrets. |
| Operator Assembly | Select documented Assembly1st-floor scope, inspection-only menus, create user through dropdown; latest Excel contains role; fill/preview/import another user; login and forced password change. Inspection menus remain hidden until Stage5; expect profile and denied role URL at this stage. |

</frozen-after-approval>

## Code Map

Graph Verify: project D-Rifqi-kerja-scanner-quality, generation2026-11-10T01:54:39Z; targeted search/coverage for access repository/middleware, routes and client clean best-effort; source verified. Graph does not prove completeness.
- server/src/access/{catalog,repository,migration}.ts: existing Stage2 foundations. Never alter003 SQL/checksum. Add explicit004 migration+runner for durable operation receipt/indexes/menu activation/invariants as needed. No auto apply at startup.
- server/src/routes/users.ts: extend CRUD and existing import/template routes; preserve lockout/password/MFA functions. Shared transactional user-policy validation reused by import; add role/me routers via index.ts. middleware/auth.ts retains requireAdmin compatibility wrapper solely for untouched videos.ts, delegating to requirePermission; streaming exceptions unchanged.
- routes/{dashboard,computers,logs}.ts: per-action guards; scan.ts untouched. client UserManagement.tsx: extend existing page/modals, do not rewrite. Add RoleManagement/AccessDenied; App/AuthContext/Sidebar fetch /api/me/menus, refresh on navigation/focus; replace other isAdmin uses with action permissions and policy flags.

## Tasks & Acceptance

- [x] Role/user services, explicit004 runner, endpoints/metadata/scopes, safe transactional mutations/audit, pagination.
- [x] ExcelJS template/parser/read-only preview/atomic idempotent commit and receipt status; one-time random credentials.
- [x] Responsive role matrix/menu preview and existing user UI extension; dynamic sidebar/access-denied/landing, in-flight guards.
- [x] Tests2a/2b, real DB race/rollback/audit/first login, regression suite and browser Operator Assembly journey.
- [x] EN/ID approval/operations/QA, isolated DB and cleanup, protected hash/change manifest.

Acceptance: Given new/renamed/inactive roles, when user forms/template/import are used, then current active DB roles determine options and server validation without deployment. Given changed permissions/menus, when an existing session navigates or calls APIs, then current DB authorization applies. Given concurrent unsafe changes or repeated imports, then no lockout/escalation/duplicate or secret persistence. Legacy dashboard/scanner/videos/logs/workstations/Locked Station and old-user login retain behavior.

## Implementation Notes

Worker owns all Stage3 application code and maintained tests. Root owns temporary DB infrastructure and delivery docs/final QA. You are not alone: preserve Stage2 and user edits; no staging/commit. Work sequentially, no implementation subagents. User approval supersedes dirty-tree/reapproval skill gates. Current HEAD predates Stage2: root snapshot tmp/stage-3/baseline defines actual delta for review. Existing ExcelJS/multer/pg/React only, no dependency installs. Use cohesive services/classes where useful, pure validation and parameterized transactions. Stable area references use documented names pending Stage4 master, clearly labelled; do not invent business mappings. Shared transaction advisory lock with actor revalidation inside transaction guards all role/user/import mutations against races. User.role remains legacy compatibility, role_id authoritative; never use names for authorization. A user.import-only actor must have usable import UI without user.manage; cannot grant higher roles. Preserve legacy regression fixture boundaries; adapt tests only where approved API contract changed. Tests use root helper tmp/stage-3/db-env.cjs run <NodeCLI> args, target ends_test; do not access original DB or uploads. Root provides test environment shortly. Leave worker available for review fixes.

## Spec Change Log

## Review Triage Log

11 November2026: all three independent layers completed before triage. The implementation worker reached its usage limit; root applies focused fixes while preserving the reviewed implementation and frozen intent.

| ID | Verdict | Evidence and route |
| --- | --- | --- |
| B01 | medium | Patch: password hashing unnecessarily holds the global administration lock; prepare hashes before the serialized write transaction and verify another mutation can finish while hashing waits. |
| B02 | high | Patch: compressed XLSX limit does not bound expanded XML; validate ZIP structure/expansion with bounded built-in zlib before ExcelJS. |
| B03 | medium | Patch: explicit400/409 is incorrectly treated as uncertain; retain HTTP status and reset rejected preview, while network/5xx retain operation identity. |
| B04 | medium | Patch: completed receipts must remain reconcilable after preview expiry; verify signature/owner, check receipt, require current expiry only for new writes. |
| B05 | medium | Patch: import-only recovery must explicitly direct the actor to an administrator with user.manage, without granting reset permission. |
| B06 | medium | Patch: preview lacks access-relevant values; show role, email, Employee ID, workstation and plant before confirmation. |
| B07 | false | Existing Edit dropdown already renders current inactive role as a disabled option, labelled nonaktif/pilih role aktif, and server rejects saving it. Add browser verification of this existing behavior. |
| B08 | high | Patch: open role detail can apply out-of-order response to the wrong form; generation guard preserves the latest intent. |
| B09 | medium | Patch: new dialogs need focus entry/trap/return and Escape; reusable hook with busy protection. |
| B10 | false | Main prompt explicitly requires Indonesian new UI and preserves old English. Whole-product bilingual UI is outside the approved task and conflicts with that instruction. EN/ID delivery docs remain required. |
| B11 | medium | Patch:004 dry-run must report CI duplicate identifiers before creating unique indexes; SELECT-only preflight. |
| E01 | medium | Patch: same definite-rejection defect as B03; add browser rejection/re-upload regression. |
| E02 | medium | Patch: operation storage key must be per actor; verify actor changes do not reuse IDs. |
| E03 | medium | Patch: completed status clears preview, selections and cached commit, preventing a second apparent intent. |
| E04 | high | Patch: same out-of-order role detail as B08; browser controls response ordering. |
| E05 | medium | Patch: reset-lockout dialogs incorrectly describe Reset MFA; action-specific confirmation text. |
| E06 | high | Patch: same expansion resource risk as B02; malformed/over-limit ZIP tests. |
| G01 | medium | Patch: maintained browser regression must verify pending clicks, lost response, status reconciliation and operation identity across reopening. |
| G02 | medium | Patch: existing access-smoke fixture lacks /me/menus and expects obsolete /profile redirect; update and exercise current-session menu refresh. |
| R01 | medium | Fixed before review: ancestor/empty-parent behavior was incomplete; shared visibleMenus, sidebar/preview trees and real DB + unit tests now cover it. |
| R02 | medium | Fixed before review: route options/export checks now delegate to single requirePermission (including any-of options); complete regression passes. |
| R03 | medium | Fixed before review: navbar caused531px body width on390px management screens; scoped keyboard-scroll wrapper, real browser now390px with no body overflow. |
| R04 | high | Patch:004 rollback must lock receipt/audit/menu/user tables from refusal checks through commit to avoid concurrent external writes being dropped. |

## Verification

Server/client build/lint; full Vitest with real isolated PostgreSQL and test2a/2b, concurrency/audit/rollback; real React browser desktop/mobile role/user/import and legacy pages. Operator Assembly through login, password change and denied URL. Preserve videos.ts SHA256. Measure local login≤1s target and paginated list≤1s under documented fixtures; production budgets remain unverified. Original DB migrations are instructions only. Do not advance Stage4–8.

Verification complete11 November2026:151 tests/35files,13 maintained fixture-browser scenarios,10 real-backend steps. Every accepted review patch covered by targeted tests or browser; details in QA. No staging/commit because the shared dirty tree includes accepted Stage2 and user changes. Root completed patches after worker usage limit. Cleanup recorded separately before status done.

All accepted review findings resolved: bounded archive/XML tests, expired-receipt replay/new expiry rejection, hashing without administration lock, clean/external-lock/duplicate-preflight migration tests;13 browser fixture scenarios and10 real backend steps pass. Inactive-role and explicit-language refutations verified. Test DB/backend removed; scratch cleanup follows validated absolute path.
