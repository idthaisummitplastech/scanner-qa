# Product requirements document

Language: English (EN)
IRQ Reporting for System-QGate | Version 0.2 | 2 November 2026 | Draft - not approved for implementation

## 1. Problem and objective

Operators currently record inspection results through a form with repeated part sections. Excel files hold responses, part lookups, conversions and consolidated inspection records. The requested feature should let an operator report several parts in one understandable workflow, then provide accurate, filterable quality reporting for staff and administrators within the existing System-QGate application.

Success means efficient multi-part reporting, unambiguous part selection, traceable submissions, approved quality metrics and preservation of the existing scanner/SOP, media, workstation, authentication and scan-log behavior.

## 2. Confirmed requirements and evidence

- C01: Extend the existing scanner-quality / System-QGate project; do not create a replacement application.
- C02: Use React, Vite and TypeScript; Node.js, Express and TypeScript; PostgreSQL via a package (`pg` already exists); ExcelJS.
- C03: Provide operator, staff and admin levels. Detailed permission boundaries require review.
- C04: Reproduce the business fields visible in the two supplied form images. The complete form, conditional branches and all dropdown choices have not been supplied.
- C05: Allow several part rows per submission at irregular reporting times. The example is part A: 12 OK, 2 NG, 1 repair; part B: 10 OK, 3 NG, 2 repair.
- C06: Offer searchable part selection from the supplied Excel catalog and barcode-assisted selection.
- C07: Produce a modern, accessible dashboard inspired by the supplied report. Exact parity depends on access to its visuals, metrics and source configuration.
- C08: English is the default for the new feature, with complete Bahasa Indonesia translations and a persistent, keyboard-accessible language selector.
- C09: Protect existing behavior and user changes; prevent duplicate actions, especially across retries and language switches.

## 3. Users and proposed permissions

User stories: As an operator, I enter shared inspection details once and report multiple parts without losing my work. As staff, I inspect quality trends and trace totals to authorized source records. As an administrator, I manage accounts, approved reference data and access while retaining current administration functions.

The following matrix is a proposal, subject to Q08 and Q15. New feature access is denied by default until explicitly assigned; a staff role must never inherit administrator privileges implicitly.

| Action | Operator | Staff | Admin |
| --- | --- | --- | --- |
| Create inspection report | Own identity and assigned scope | Only if explicitly allowed | Only if explicitly allowed |
| Read report history | Own reports in assigned scope | Assigned plant/area scope | Authorized administrative scope |
| Read IRQ dashboard/export | Own summary if approved | Assigned reporting scope | Authorized reporting scope |
| Correct/void committed records | Request correction | Proposed correction authority | Proposed audited authority |
| Manage users and roles | No | No | Yes, existing admin controls retained |
| Maintain part/options catalog | No | Proposed read access | Proposed approved maintenance |
| Existing SOP scanner/media/workstation features | Preserve current rules | No new rights by default | Preserve current rules |

Plant, working area and supplier/manufacturer are separate concepts. A label containing GIIC inside KIIC reporting does not grant GIIC access. Attribution uses a logged-in user ID; historical inspector labels do not automatically create accounts. Reporting on behalf of another inspector is a requester decision (Q09).

## 4. Scope and exclusions

Proposed first delivery: IRQ entry, multi-part batch review and commit, own/scoped history, staff dashboard with drilldown, admin role extension, controlled master-data import, bilingual new screens, audit evidence and filtered Excel export.

Conditional scope: defect-type breakdown and Pareto (Q16), historical migration (Q17), correction workflow (Q15), persisted drafts (Q14), camera scanning (Q11) and export templates (Q19). Confirm before treating these as committed work.

Excluded without new approval: replacement of current scan dashboard; rewriting public scanning or media playback; global UI redesign/localization; changing legacy scan-log counting; deployment; production data edits; external translation services; general offline synchronization; new SSO/MFA implementation; fixing unrelated historic audit findings.

## 5. Numbered functional requirements

- FR01 Identity and access: reuse existing login, MFA and forced-password-change behavior. Enforce role and plant/area/report ownership on every new API and export; hiding a menu is insufficient. Reject forged inspector or scope IDs.
- FR02 Inspection context: capture Working Date, Working Shift, Inspector Name, Inspection Type and Working Area. Distinguish working date from server submission time. Preserve the selected context while adding rows; switching area must flag incompatible parts without silently deleting entries.
- FR03 Reference data: maintain stable IDs and active status for parts/options. Seed proposals from Excel using preview, validation, conflict resolution and explicit commit. Preserve part numbers as text, including leading zeros and punctuation. Do not infer the full list of allowed choices from historical observations alone.
- FR04 Part selection: searchable combobox shows part number, description, model and context. Server-search bounded results. A barcode uses a read-only lookup separate from the SOP scan endpoint. One exact authorized active match selects the part; zero matches retains the row with localized guidance; multiple matches require selection. Never guess a first match.
- FR05 Repeatable rows: each row captures Method Checking, Part Number, Total OK, Total NG, Total OK Instant Repair and optional Remarks. Provide Add part, Remove row, row count, per-row validation and a review step. Do not impose fixed Google Form section counts. Provisional maximum: 50 rows per batch, server enforced, pending Q13.
- FR06 Quantities: propose required non-negative whole numbers, with zero distinct from blank. Reject non-finite, fractional, negative or out-of-range inputs at client and server; numerical limits and whether all-zero rows are allowed require Q05/Q13. Do not enforce repair <= NG until its business meaning is confirmed.
- FR07 Reliable commit: validate all rows then commit the batch and its lines in one database transaction (proposed all-or-nothing policy, Q13). Validation failure returns row-specific errors and commits nothing. A successful batch has one stable receipt ID and stored line IDs.
- FR08 Retry safety: one operation ID per submission intent; replay with the same actor/scope and unchanged payload returns the existing receipt. A changed payload with the same key returns a conflict. Concurrent requests with the same key must not create two batches. A timeout shows an uncertain state and supports status reconciliation/safe retry before allowing a new intent.
- FR09 History and correction: show working date, submitted time, inspector, context, part rows and receipt. Server pagination defaults to 20, proposed maximum 100. Allow repeated legitimate reporting for the same part/date/shift; do not enforce a false natural uniqueness rule. Changes to committed records require an approved audited policy, not silent overwrite.
- FR10 IRQ dashboard: add a separate quality module. Provide working-date range, shift, inspection type, area and part filters; inspector, model and customer filters subject to scope. Show initial OK, initial NG and instant repair as distinct measures. Approved derived rates, total inspected, trends and top-N comparisons follow the metric contract below.
- FR11 Drilldown/export: each chart selection opens a consistently filtered, authorized result list; display active filters and data-as-of time. Export the authorized filtered dataset through ExcelJS, with stable IDs, explicit date meanings and safe literal user text. Do not silently export only the visible page. Large export delivery and limits require Q19/Q20.
- FR12 Language and accessibility: fully translate new UI, validation, chart labels, errors and accessibility text. Persist language safely; default English without a saved preference. Switching language must preserve form values, row identity, filters, focus where practical and pending operations. It must not submit, duplicate controls, rescan or reset data. Existing unrelated screens retain current language behavior; the new selector's scope must be clear.
- FR13 Failure recovery: cover unavailable catalog, permission denial, expired session, rejected rows, network loss, uncertain commit, empty history/dashboard and export failure. Retain the draft when safe; do not promise cross-session draft recovery until Q14 is answered.
- FR14 Audit: record actor, inspector, working date, submission time, scope, batch/line IDs, import provenance and correction events. Apply approved retention/access rules (Q24); avoid storing credentials or unnecessary personal data.

## 6. Metric contract requiring requester approval

The screenshots describe OK and NG at initial inspection and instant repair of previously NG parts. However, the supplied consolidated sheet contains 1,693 rows where stored repair exceeds stored NG. This is an observed inconsistency with a simple subset interpretation, not proof that the values are incorrect. Q05 must resolve the definition before final validation and derived metrics.

| Metric | Proposed calculation | Approval condition |
| --- | --- | --- |
| Initial OK / NG / instant repair | Sum each approved line field independently | Confirm definitions, date grain and inclusion policy |
| Initial inspected | Initial OK + initial NG | Only if mutually exclusive initial outcomes |
| Initial NG rate | SUM(initial NG) / SUM(initial inspected) | Approved population; denominator zero displays N/A |
| First-pass yield | SUM(initial OK) / SUM(initial inspected) | Same population; no averaging row percentages |
| Final OK / unresolved NG | Initial OK + repair / initial NG - repair | Only if repair is a subset of that same initial NG population |
| Defect Pareto | Sum defect quantities by approved defect type | Requires structured defect details and multi-defect counting policy |

For the user's two example rows, raw sums are OK=22, NG=5, repair=3. If the subset model is approved, inspected=27, final OK=25 and unresolved NG=2. Adding all three raw quantities as inspected=30 would double-count repair. Until approved, derived quantities remain explicitly unavailable in the reviewed design.

Working date is the proposed reporting grain; submitted time supports audit. Re-check populations are displayed separately by default in the proposal to avoid implying unique physical pieces. Their combination, date boundaries, shift crossing midnight and timezone require Q06/Q07. Never identify an existing scanner MATCH as a product-quality OK result.

## 7. Measurable acceptance criteria

| ID | Required evidence |
| --- | --- |
| AC01 | Existing repository preserved; SOP scanner, media playback, scan logs, MFA and admin operations pass applicable regression checks. |
| AC02 | Operator submits the two example part rows as one receipt with exactly two lines and raw totals 22 / 5 / 3; row removal/editing works before review. |
| AC03 | Missing context, blank required counts, negative/fractional inputs, inactive parts and invalid scope produce translated field/row errors with no commit. |
| AC04 | Exact, unknown and ambiguous barcode cases select correctly or require a decision; no SOP scan log or automatic quantity increase occurs. |
| AC05 | Double-click, repeated Enter, concurrent same-key requests and lost-response retries result in one committed batch; changed-payload replay conflicts. A later intentional report is accepted with a new key. |
| AC06 | EN/ID key parity, interpolation, accessible toggle, reload preference and stable state during pending/failing requests are verified. |
| AC07 | Approved sample totals reconcile across history, dashboard, drilldown and export; detail joins never multiply line totals and invalid historical records are separately reported. |
| AC08 | Direct API attempts by wrong role, owner or plant/area are denied, including export and lookup; staff gains no legacy admin access. |
| AC09 | Growing lists use server filtering/sorting/pagination, 20 rows by default and enforced bounds; deterministic order has a unique tie-breaker. |
| AC10 | Proposed performance targets below are measured with dataset, concurrency and actual results recorded; unmet/unverified targets are disclosed. |
| AC11 | New workflows render and operate at 1440px desktop, 768px tablet and 390px mobile; keyboard entry, errors and long translations remain usable. |
| AC12 | Approved import plan has preview, provenance, conflict report, reconciliation and repeat-import protection; no automatic historic import or production migration. |

## 8. Performance and nonfunctional requirements

Proposed reference workload, not measured production facts: 100,000 inspection lines, 1,339 catalog labels, 20 concurrent users, same-LAN desktop browsers, warm application/DB and a representative one-month dashboard filter. Q20 must confirm expected scale and actual execution/proxy limits.

Proposed p95 budgets: login <=1 second for the normal successful application-controlled password flow; part lookup <=300 ms API and <=500 ms usable result; paginated history <=700 ms API; one-month dashboard <=1.5 seconds API; a 50-row batch <=1.5 seconds API and <=2 seconds receipt visible. Login timing starts at password request and ends on authenticated response; MFA user interaction and external network effects are reported separately. These are review targets, not verified promises.

Preserve password hashing, authorization, MFA, existing rate limits and parameterized SQL. Measure full relevant paths, not only one fast query. Keep large exports/imports bounded and within measured runtime constraints, or propose an approved tracked job mechanism. Cache only within correct authorization and freshness boundaries. Proposed dashboard refresh is manual plus refresh after confirmed commit when that screen is revisited; polling and freshness SLA require Q18.

## 9. Risks, assumptions and open decisions

Primary risks: unknown full form branches and dashboard contract; ambiguous parts/barcodes; uncertain repair semantics; date outliers; overlapping workbooks; unapproved staff authority; existing uncommitted user changes; startup database initialization that can mutate a live DB.

Assumptions requiring review: shared context per batch, atomic submission, 50-row limit, operator-bound inspector, KIIC-first rollout, no mandatory staff approval step, and separate IRQ navigation. The questionnaire Q01-Q24 owns unresolved decisions. No implementation approval is recorded. Returned answers update this version before scope sign-off.
