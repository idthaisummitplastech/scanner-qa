# Proposed technical plan and change boundaries

Language: English (EN)
Version 0.2 | 2 November 2026 | Planning only - execution requires scope approval

## 1. Verified baseline

Repository: D:/Rifqi/kerja/scanner-quality; package name system-qgate; branch main; inspected HEAD 1a857f92a47c577dbbddc31699867d9f16b506ff. The folder and package naming refer to the same inspected project. Verify the deployed revision separately (Q01).

Package manifests already declare React 18, Vite 6, TypeScript, Tailwind and html5-qrcode in client; Express 4, TypeScript, pg 8, ExcelJS 4, JWT/bcrypt and MFA libraries in server. No stack replacement or package installation is needed to prepare these documents. Lockfile/resolved versions must be checked before implementation; do not upgrade as an incidental change.

Observed integration points: App.tsx exposes public scanner routes / and /scan, protected /logs, and admin-only /dashboard, /videos, /computers and /users. Server dashboard statistics query scan_logs; they are scanner statistics, not IRQ quality metrics. User types and middleware currently use admin/operator. User routes normalize non-admin role input to operator, including bulk import; a staff UI option alone would therefore be insufficient.

The existing public barcode handler calls POST /api/scan, which writes scan_logs and can trigger SOP media playback. New part lookup must use a separate read-only IRQ path. Do not reuse this business action for form selection.

No established localization dependency is declared in the inspected client manifest; the new feature requires a scoped solution proposal. Review existing conventions before selecting a maintained i18n library, and obtain authorization for any new dependency. Do not translate all legacy screens implicitly.

An existing QA report is historical and does not describe the current scripts accurately: server Vitest and lint scripts now exist. It is not evidence that current code has passed or failed those older checks. No application tests/build/lint were run during this planning task.

## 2. Preserve existing work

Initial working tree contained a modified client/src/pages/UserManagement.tsx and untracked .vscode/ plus docs/qa/. Preserve all of these. Re-read current status/diff before implementation; another contributor may change them after this snapshot. Do not reset, clean, checkout over, reformat or silently replace user changes.

Existing .gitignore covers dependencies, .env, build outputs, uploads, media and logs. No rule was changed during planning. Consider only task-specific ignore needs after approval; keep product docs, maintained tests, lockfiles and .env.example trackable. Do not broadly ignore all PDFs or screenshots because some are intended deliverables.

## 3. Proposed allowed change surface

Prefer new modules under client/src/features/irq/ and server/src/modules/irq/, with tests adjacent to the new logic. These paths are proposals, not created implementation directories. Keep presentation, API handlers, domain services and PostgreSQL repositories separate. Use focused service classes where they encapsulate transactions/business policy; React remains idiomatic functional components.

Minimal shared integration may affect client App/types/AuthContext/Sidebar/Navbar and the existing UserManagement page; server index/auth middleware/types and users routes/import templates; plus additive migration registration. Each shared edit requires an explicit rationale and regression evidence. Existing users APIs must accept/validate staff deliberately, not silently coerce it. New staff does not gain legacy requireAdmin access.

Protected legacy behavior: PublicScanner, FullscreenLoopPlayer, media upload/stream signatures, workstation/IP binding, scan routes/log/export, existing dashboard metrics, login/MFA/password workflow and deployment configuration. Reuse documented contracts; do not rewrite these modules to implement IRQ. If a change is unavoidable, explain its smallest scope before editing and expand approval when material.

## 4. Proposed API contract

Names below are review proposals, not existing endpoints:

| Endpoint | Purpose and invariant |
| --- | --- |
| GET /api/irq/options | Authorized active dropdown options; stable codes separate from labels. |
| GET /api/irq/parts?q=... | Bounded server-search of authorized active variants; deterministic order. |
| GET /api/irq/parts/resolve?barcode=... | Read-only exact lookup; explicit zero/one/multiple results; no legacy scan side effects. |
| POST /api/irq/batches | Validate canonical context and lines; actor from session; atomic transaction; Idempotency-Key and request hash. |
| GET /api/irq/operations/:key | Actor/scope-bound status/receipt reconciliation; never expose another user's key. |
| GET /api/irq/reports | Scoped server filtering/sorting; page size 20, maximum 100 proposed. |
| GET /api/irq/reports/:id | Authorized receipt and lines; no cross-owner/plant IDOR. |
| GET /api/irq/dashboard | Approved aggregations over authorized line population; explicit filter grain. |
| GET /api/irq/export | Filtered authorized ExcelJS output; approved bounds and formula-injection protection. |
| POST /api/irq/catalog-import/preview and /commit | Admin-only validated preview and explicit idempotent commit, if approved. |

Return stable machine error codes and row/field identifiers for localized UI messages. Treat legacy apiRequest behavior carefully: it throws a message string and handles 401 globally. A scoped new adapter may be required for structured validation, status reconciliation and draft recovery; avoid breaking existing callers.

## 5. Transaction, concurrency and data model

Use one checked-out pg client for the batch transaction. Database-backed operation uniqueness is scoped by actor and applicable scope, with canonical payload hash, batch receipt and committed status written atomically. Check identical replays before mutation, serialize concurrent attempts, and ensure rollback leaves no partial lines. Do not rely on a process-local flag or pre-insert SELECT alone for cross-process safety.

Handle the uncertain-commit window, including a response lost after COMMIT: look up/replay the same operation ID. Changed payload + reused key conflicts. Define retention/expiry so expired idempotency records cannot turn a retry into an unnoticed new report. A confirmed previous batch and a new intentional batch remain distinct even for identical values.

Use additive IRQ tables, stable primary/foreign keys and bounded quantity/text values. Keep working_date distinct from submitted_at. Snapshot relevant part labels/metadata or version the catalog so historic reports are stable. Optional defect and correction tables depend on approved scope. Do not execute SQL against production during development or planning.

Current server startup calls initDb and performs schema initialization. Never start it against an unknown DATABASE_URL merely to inspect behavior. Prepare versioned additive migration scripts, preflight checks, backup/restore and rollback strategy in staging; preserve existing boot behavior unless its change is specifically approved. No migration runner dependency is assumed.

## 6. Performance and query plan

Apply authorization predicates before list pagination/counts and within all aggregates. Allowlist sort/filter fields; use parameterized SQL. Use bounded page sizes and stable ordering such as working_date DESC, id DESC. Choose cursor pagination when deep/changing lists justify it without changing agreed navigation silently.

Candidate indexes include batch scope + working_date + id, inspector ownership + working_date, line batch_id, part variant lookups and actor/scope/operation uniqueness. Final composite order follows actual WHERE/JOIN/ORDER BY patterns and EXPLAIN (ANALYZE, BUFFERS) on representative staging data. Review write/storage costs and existing indexes; do not add every candidate blindly. Prefer foreign-key filters before aggregation, narrow projections and separate/preaggregated defect queries to avoid N+1 and multiplied totals.

Measure PRD budgets under approved workload, with warm/cold and network conditions stated. Discover actual IIS/Node/query execution limits rather than inventing timeouts. Keep heavy ExcelJS import/export bounded; large jobs require an approved durable job/status design. Do not add untracked fire-and-forget tasks or a new queue by default.

## 7. Proposed tasks mapped to acceptance criteria

| Task | Scope | Criteria |
| --- | --- | --- |
| T01 | Resolve blocking questionnaire answers, revise documents, record explicit approval | All scope gates |
| T02 | Snapshot current changes; run safe baseline checks; confirm isolated staging DB | AC01 |
| T03 | Add validated role/scoping support with compatibility checks and session policy | AC01, AC08 |
| T04 | Add catalog/import preview, variant identity and read-only barcode lookup | AC03, AC04, AC12 |
| T05 | Add batch transaction, idempotency, receipt and structured errors | AC02, AC03, AC05 |
| T06 | Build bilingual entry/review/history with safe state and accessible controls | AC02, AC06, AC09, AC11 |
| T07 | Add approved metric queries, scoped dashboard, drilldown and Excel export | AC07-AC10 |
| T08 | Add optional approved defect/correction/history features only | AC07, AC12 |
| T09 | Regression, permissions, concurrency, localization, visual and performance QA | AC01-AC12 |

After approval, refine each task into small reviewable commits without committing user changes implicitly. Report baseline failures separately. Feature availability can be staged behind an approved flag if useful; hiding a menu never substitutes for backend authorization. Production enablement, migration, merge and deployment require authorization.
