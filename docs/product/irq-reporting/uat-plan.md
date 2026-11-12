# Acceptance and regression verification plan

Language: English (EN)
Version 0.2 | 2 November 2026 | Planned checks - not executed application tests

## 1. Test setup and sign-off

Use a confirmed isolated PostgreSQL database, non-production accounts for every role/scope, approved fixture catalog variants and known metric controls. Record browser/device versions, repository revision, database version, dataset size and concurrency. Verify server startup and tests cannot reach production. Requester confirms semantic rules and witnesses UAT before release authorization.

## 2. Test scenarios

| ID | Scenario and expected result | Criteria |
| --- | --- | --- |
| U01 | Log in with existing password/MFA/forced-change flows; outcomes and restrictions match baseline. | AC01 |
| U02 | Operator enters shared context and two parts, 12/2/1 and 10/3/2; review and receipt show two lines and raw totals 22/5/3. | AC02 |
| U03 | Add/edit/remove rows, change context and switch EN/ID; stable row identities and values persist; incompatible part/context is flagged. | AC02, AC06 |
| U04 | Blank required fields, negative/fractional/overflow counts, malformed IDs and inactive references fail on client and direct API; nothing commits. Test zero separately from blank and approved all-zero policy. | AC03 |
| U05 | Exact scan selects a single allowed variant. Unknown scan retains entry with recovery. Ambiguous PN requires explicit variant choice. Leading zeros survive. | AC04 |
| U06 | Scanner Enter, repeated scan and language toggle never submit the form, add duplicate rows, increase quantity or generate legacy scan/media actions. | AC04, AC06 |
| U07 | Double-click, repeated Enter and concurrent identical-key requests from two clients create one batch/receipt only. | AC05 |
| U08 | Simulate commit then lost response; same-key status/retry returns original receipt. Same key plus different payload conflicts; a later new intent with a new key succeeds. | AC05 |
| U09 | Force one invalid line or DB error mid-batch; transaction commits zero batches/lines; rollback and retry behavior is consistent. | AC03, AC05 |
| U10 | Switch language while pending, after validation failure, after timeout and after success; one event lifecycle/receipt, unchanged business data and complete localized messages. | AC05, AC06 |
| U11 | No saved preference defaults to English; selection persists through navigation/reload; storage denial does not crash. Check keys, interpolation, dates and document lang. | AC06 |
| U12 | Anonymous, wrong owner, wrong role and wrong plant/area attempts fail on every new endpoint, including lookup, operation status, detail, dashboard and export. Manipulated client scope/inspector does not override server permissions. | AC08 |
| U13 | Staff uses approved IRQ features but cannot access legacy admin dashboard/media/users/computers; role updates/import reject invalid roles rather than coercing. Verify session-policy behavior. | AC01, AC08 |
| U14 | Known fixture with one inspection line and two defect records: line totals count once. Two distinct legitimate lines with identical quantities both count. | AC07 |
| U15 | Approved repair formulas, zero denominator, re-check filtering, date boundaries and midnight shifts reconcile across dashboard, drilldown and export. Unapproved metrics remain unavailable. | AC07 |
| U16 | Page through >20 rows with sorting/filter changes; bounded requests and deterministic order; no full dataset download. Check authorized counts and concurrent insert behavior. | AC09 |
| U17 | Export all approved filtered rows, not merely the current page; compare totals and IDs. Formula-like remarks remain literal. Check large-result limits and failure feedback. | AC07, AC09 |
| U18 | Import preview rejects ambiguous variants, malformed dates and unresolved quantities; repeated import is safe; overlapping source copies do not silently double-load facts. | AC12 |
| U19 | Correction/void scenarios follow approved policy with audit trail and consistent dashboard results. No silent deletion. | AC07 |
| U20 | Keyboard-only use, focus, combobox, dialogs and status announcements; 1440/768/390px layouts in EN/ID; long labels and remarks do not overlap controls. | AC11 |
| U21 | Measure login, part search, lists, batch commit and dashboard against approved budgets with representative data/concurrency; retain p50/p95 and limitations. | AC10 |
| U22 | Exercise legacy USB/camera/manual SOP scan, MATCH/NOT_FOUND, looping media, workstation binding, scan history/export, media management, user admin and MFA regression suites. | AC01 |

Camera scenarios require confirmation of secure-origin support and device permissions; documented deployment currently uses HTTP behind IIS. If unavailable, test manual/USB paths and report camera checks as blocked, not passed.

## 3. Verification layers and commands

Domain/API tests: validation, role/scope enforcement, error codes, metric population and transaction policy. PostgreSQL integration: concurrent idempotency, atomicity, FK/uniqueness behavior, date boundaries and joins. UI/E2E: row editing, barcode resolution, locale/pending state, session recovery and responsive access. Performance: timed representative requests and query plans in staging.

Existing commands to inspect and run after approval/safe setup: npm.cmd run lint; npm.cmd run build; npm.cmd test. Server uses Vitest; client test currently only prints a placeholder. A real frontend/E2E harness is not assumed to exist. Baseline failures must be recorded before feature changes; a build pass alone is not journey verification.

## 4. Release gate

Every approved criterion has evidence, unresolved defects are listed with severity and reproduction, requester UAT sign-off is recorded, rollback is reviewed, and deployment authorization is explicit. No test in this plan is claimed as executed by the planning task. The accompanying qa-report.md describes document checks only.
