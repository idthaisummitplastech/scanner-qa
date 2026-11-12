# Stage 3 technical plan

Version1.0 · 11 November2026 · scope [approved](approval.en.md), implementation complete; see QA for evidence and limits. Final behavior remains governed by detail3.4–3.8 in Downloads; those documents are not updated.

Goal: administrators configure roles/access, assign dynamic roles and import users through password-free Excel previews. Inspection dashboard/forms/master remain later stages. Stage2 A01–A07 remain, including Operator Migrasi, log scope, public-scanner exceptions and independent account-policy flags.

## Flow and visual direction

1. Super Admin opens Role Management → searchable/paginated list → add/edit/copy role → name/description/status and both policy flags → grouped permissions, area references and menus → sidebar preview/warnings → save. Changes immediately become available for user assignment.
2. Existing User Management page/modals → server-provided active role dropdown and account status → validation based on role flags → save with audit. An inactive current assignment remains labelled so the administrator can replace it.
3. Administrator with user.import downloads the dynamic template → fills it without passwords → uploads xlsx → reviews per-row status/errors and stale-template warnings → imports valid rows → receives random passwords once → user logs in and must change password. Retries retain operation identity; uncertain outcomes are reconciled without replaying passwords.
4. Navigation fetches server menus on navigation/focus/refresh. Revoked permissions/menus immediately deny APIs; the Access Denied page explains and links to Profile. No available menus means Profile landing. Inspection-only roles do not receive inspection links before Stage5.

Colors, typography and components follow existing UI/final mockups: dark/teal panels with the existing light-theme behavior. Role/user lists use server pagination default20/max100. Role forms include grouped matrices, menu selection/permission auto-select warnings and preview. Desktop panels sit side by side where space permits; mobile stacks them with labelled table scroll areas. Keyboard labels/focus, pending/disabled, field errors, empty and success states must be clear. Non-submit actions use button type; pending mutations cannot be repeatedly submitted. New UI is Indonesian under the main prompt; unrelated legacy localization is unchanged.

## Tasks and acceptance

- [x] AC01 Role CRUD/copy/status APIs, permission/menu catalog and scopes, current active options; reject system/assigned role deletion.
- [x] AC02 Per-action requirePermission server guard, current DB reads, menu endpoint and direct403/denied page; videos.ts compatibility without editing that file.
- [x] AC03 Extend user role_id/is_active, both flags, inactive-role state and pagination; preserve existing password/MFA/workstation.
- [x] AC04 Dynamic hidden-sheet/named-range/validation template for60+roles, metadata/instructions; user.import only. Read-only preview, email/duplicate/role/policy validation,5MB/2000rows and rejection of password templates/formulas/dangerous prefixes.
- [x] AC05 Single-transaction commit, actor/target revalidation, idempotency/status reconciliation; strong random passwords once, hashes stored, mandatory first-login change.
- [x] AC06 Account/role/menu anti-escalation and lockout including concurrency; secret-free audit, explicit004 migration/rollback,003 unchanged.
- [x] AC07 Role UI, user extension, endpoint sidebar, session refresh and fallback; enable only new Role/User screens.
- [x] AC08 Mandatory2a/2b tests, legacy regression and browser Operator Assembly through login; isolated evidence/DB, EN/ID documentation and cleanup.

Given a new active role, when user forms/templates open, then it appears without deployment and invalid/inactive roles are rejected server-side. Given changed permissions/menus, when the same session navigates/calls APIs, then current DB access applies. Given concurrent/repeated mutations or a limited actor, then no lockout/escalation/duplicates or audit secrets occur. Given legacy users/features, when regressions run, then scanner/streaming, scoped logs and login work.

## Implementation decisions and limits

Separate role/account/import/audit services and repositories from handlers/presentation; use service classes where contracts/transactions benefit, pure validators and composition under Express/React. No new frameworks/dependencies. Parameterized SQL throughout. Access mutations share a transaction lock and re-read actors inside transactions to avoid races. Areas use names explicitly documented in the spec, not master implementation or inferred supplier-code mapping. Permissions come from DB per request; JWT is identity only. Legacy role text remains compatibility, not authority.

Add a new004 migration/explicit runner if needed for idempotency/indexes/invariants; never change reviewed003 SQL checksums already applied by the user. Only the test DB is migrated during this task. No automatic startup migration. Root captured86baseline files after Stage2 and the videos.ts hash for Stage3-delta review. Preserve the shared dirty tree; no staging/commit/deployment.

Measure local login≤1second and paginated lists≤1second under documented fixture conditions and measurement boundaries. Do not claim production latency; representative volume/concurrency and hosting limits remain unknown. Verification includes duplicate clicks, retries, lost responses/operation status and changing permissions/menus where relevant. Do not build inspection forms/dashboard to satisfy checks belonging to later stages.

Verified11 November2026:151/151 tests,13 fixture-browser scenarios and10 real-backend browser steps passed. Recovery retains per-actor ID and signed preview payload in sessionStorage, never passwords. Archive5MB/24MB-expanded and XML-node limits precede parsing. Dry-run004 reports CI identifier conflicts; stop apply when ready=false.
