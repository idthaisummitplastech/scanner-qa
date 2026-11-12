# Requester clarification questionnaire

Draft v0.2 | 2 November 2026 | English (EN)

Complete the answer fields, save the PDF, and return the saved file. Use a PDF viewer supporting interactive forms. You may print and write answers; reference Q01-Q24 on continuation attachments.

If an answer is unknown, name the decision owner and expected date. Confirm proposals explicitly or provide alternatives. Answers in either language use the same question IDs; complete one version only.

Returned answers update a revised PRD and flow. They do not automatically approve implementation. The final review disposition may identify an explicit decision and its exact scope.

## Q01. Project and deployment

Impact: Core integration | C01, AC01, T02

Is scanner-quality / System-QGate the exact application to extend? Identify the deployed branch/revision, application owner and staging environment.

The inspected folder is scanner-quality and its package name is system-qgate. Confirm whether production differs or another repository must be used.

Answer:

____________________________________________________________

## Q02. Rollout scope

Impact: Scope-dependent | FR01-FR04, AC08

Which plants, departments and working areas are included in the first release? Is KIIC-only rollout correct, and how should GIIC or supplier-labelled parts be handled?

List permitted scopes and cross-plant reporting exceptions. Supplier/manufacturer labels are not automatically access permissions.

Answer:

____________________________________________________________

## Q03. Complete form and required fields

Impact: Core form completeness | C04, FR02, FR05, FR13

Provide the full current Google Form or an export/screenshots of every section and conditional branch. Confirm all required/optional fields and dropdown dependencies.

The supplied images show shared context plus method, part, OK, NG, instant repair and remarks only. Identify omitted fields and attach supporting materials separately if needed.

Answer:

____________________________________________________________

## Q04. Dashboard baseline and source

Impact: Dashboard parity and metric approval | C07, FR10, AC07

Provide dashboard screenshots/export and its Looker data-source configuration. Which workbook/sheet or live Google Sheet feeds each chart and KPI?

The link could not be accessed. Confirm exact metrics, filters, formula definitions, date field, targets and an example period with trusted totals. S3 consolidated data is only a candidate.

Answer:

____________________________________________________________

## Q05. OK, NG and repair definitions

Impact: Core quantities and derived metrics | FR06, FR10, AC02, AC03, AC07

Does instant repair belong to the same initial NG population, refer to earlier reported NG, or represent a separate outcome? Approve formulas, count bounds and whether all-zero rows are valid.

Example totals: OK 22, NG 5, repair 3. Under a subset model inspected=27, final OK=25, unresolved NG=2. Historical data has repair>NG; explain handling rather than assuming an error.

Answer:

____________________________________________________________

## Q06. Initial checks and re-checks

Impact: Aggregate correctness | FR10, AC07

Should initial internal, supplier, customer re-check and logistic re-check quantities be shown separately or combined? What does total inspected mean if the same physical part is checked again?

Specify approved numerator/denominator and population for NG rate/yield. No serial/lot-level physical-piece identity was confirmed.

Answer:

____________________________________________________________

## Q07. Dates and shifts

Impact: Core reporting boundaries | FR02, FR10, AC07

Confirm reporting timezone, shift names/start/end times, the working-date rule for night shifts, and allowed past/future entry dates. How should historical date outliers be handled?

Working date differs from submitted timestamp. Sources include dates in 2016, 2019 and 2028; do not assume all rows belong to 2026.

Answer:

____________________________________________________________

## Q08. Role and scope permissions

Impact: Core authorization | FR01, AC08

Approve or amend the PRD permission matrix for operator, staff and admin. Who may view, create, export, correct and administer data, and within which plants/areas?

Clarify whether operators see only their own reports and whether staff can submit. Staff should receive no legacy administrator access unless explicitly authorized.

Answer:

____________________________________________________________

## Q09. Inspector attribution

Impact: Core identity integrity | FR01, FR02, FR14

Must Inspector Name always be the logged-in operator, or may users report on behalf of another inspector? How are inspector records linked to existing accounts?

If on-behalf entry is permitted, identify authorized roles and audit requirements. Historical labels must not automatically become login accounts.

Answer:

____________________________________________________________

## Q10. Catalog ownership and variants

Impact: Catalog correctness | FR03, FR04, AC04, AC12

Is S2 DATABASE the approved current part catalog? Who maintains active parts and resolves duplicate part numbers, description/model variants and area-name mappings?

There are 1,339 labels and 785 part numbers; even area+part has two duplicated combinations. Confirm selection/display rules and inactive historical reference handling.

Answer:

____________________________________________________________

## Q11. Barcode content and devices

Impact: Barcode feature | FR04, AC04, AC11

Provide several exact raw barcode scans, including an ambiguous part example. Confirm scanner type (USB/manual/camera), symbology, terminator, prefixes and alias rules.

Does a scan contain PN only, a composite label, or a lot/serial code? Camera support needs device permissions and a compatible secure origin; existing deployment documentation describes HTTP.

Answer:

____________________________________________________________

## Q12. Repeated part rows

Impact: Row semantics | FR05, FR07, AC02, AC05

Can the same part appear twice within one batch or several times per shift/day? Should rows remain separate or be intentionally merged, and is lot/line/reason needed to distinguish them?

Preventing accidental request replay must not reject legitimate repeated inspections. Specify any business uniqueness rule explicitly.

Answer:

____________________________________________________________

## Q13. Batch limits and submission policy

Impact: Core commit behavior | FR05-FR08, AC02, AC03, AC05

Approve a maximum of 50 part rows per submission, or specify another limit. Should one invalid row reject the entire batch (recommended proposal) or permit partial success?

Confirm quantity/text bounds, review-before-submit behavior and receipt requirements. Partial success requires a separately designed retry contract.

Answer:

____________________________________________________________

## Q14. Drafts and network interruptions

Impact: Recovery scope | FR08, FR13, AC05, AC06

Must unfinished reports survive reload, logout, workstation changes or network outages? Are local drafts on shared PCs acceptable, or must drafts be stored per user on the server?

Full offline synchronization is outside the proposed scope. Define draft expiry, shared-device privacy, storage unavailability and session-expiry recovery.

Answer:

____________________________________________________________

## Q15. Corrections and review

Impact: Correction feature | FR09, FR14, AC07

How are committed mistakes corrected: audited edits, amendment/void records, or staff-reviewed requests? Is staff approval required before a report contributes to dashboard totals?

Specify allowed roles, time window, required reason and dashboard inclusion. No mandatory approval queue has been assumed.

Answer:

____________________________________________________________

## Q16. Defect detail and Pareto

Impact: Defect feature and charts | FR05, FR10, AC07

Must operators enter NG Type, NG Qty, per-defect repair and specified sub-part numbers as well as totals? Can one physical NG part have several defect types?

S3 includes repeated defect fields and a separated detail sheet. Confirm requiredness, reconciliation, number of details, NG groups and whether 73 observed labels are the approved lookup.

Answer:

____________________________________________________________

## Q17. Historical migration

Impact: Historical import | FR03, FR10, AC12

Should history be imported? Identify the authoritative workbook/sheet, coverage dates, overlap between sources, cutoff, correction owner and signed-off control totals.

Raw responses, conversion staging, consolidated facts and separated defect rows must not be blindly concatenated. Decide treatment of missing methods, quantities, dates and unmatched parts/inspectors.

Answer:

____________________________________________________________

## Q18. Dashboard refresh and targets

Impact: Dashboard behavior | FR10, AC07, AC10

Approve charts, drilldowns, reporting periods, default date range, data freshness and refresh behavior. Are yield/NG targets or alert thresholds required?

Proposed filters use working date. Manual refresh is the baseline proposal; polling, targets and comparisons require explicit definitions. Attach a trusted sample period for reconciliation.

Answer:

____________________________________________________________

## Q19. Export contract

Impact: Export scope | FR11, AC07, AC09

Which Excel exports are required, with which sheets, columns, language, filters, row limits and expected maximum size? Are PDF report exports also required?

Proposed Excel export covers authorized filtered rows, not only the visible page. Confirm large-export delivery and sensitive columns; this planning PDF package is separate from app export functionality.

Answer:

____________________________________________________________

## Q20. Infrastructure and performance

Impact: Performance and deployment design | AC10, technical plan

Confirm hosting/IIS/Node/PostgreSQL environment, execution/proxy limits, HTTPS availability, expected data growth, peak concurrent users and normal network/device conditions.

Review proposed workload and latency budgets: login <=1s; lookup <=300ms API; list <=700ms; dashboard and 50-row commit <=1.5s API at p95 under stated conditions. No production measurements exist yet.

Answer:

____________________________________________________________

## Q21. Part metadata mapping

Impact: Metadata-dependent reporting | FR03, FR10, AC07, AC12

Approve mappings for Part Name, Model, Status Part, Manufactured By, Customer, DELIVERY BY and supplier fields. Which values may be missing, and should historical metadata be frozen?

S2 supplier/delivery columns do not automatically equal S3 Manufactured By. Define authoritative mappings and whether renamed parts affect historical display.

Answer:

____________________________________________________________

## Q22. User lifecycle and sessions

Impact: Role integration | FR01, AC01, AC08

How should staff accounts be created/imported, assigned scopes, deactivated and updated? What must happen to existing sessions after a role/scope change?

Preserve MFA and forced-password controls. Confirm whether existing accounts remain unchanged and who may administer users; do not convert all operators automatically.

Answer:

____________________________________________________________

## Q23. UI, languages and UAT devices

Impact: UI acceptance | FR12, AC06, AC11

Approve the proposed UI direction and new-feature-only localization boundary. Identify actual desktop/tablet/mobile devices, browsers, accessibility needs and EN/ID terminology reviewers.

English defaults on first use; the toggle preserves form state. Confirm branding, preferred density and whether camera scanning is part of acceptance.

Answer:

____________________________________________________________

## Q24. Ownership, retention and approval

Impact: Final scope sign-off | FR14, release gate

Identify requirement owner, data owner, UAT approver and implementation approver. Specify report/audit/draft retention and sensitive-data access. List deferred items and acceptance blockers.

Returning answers clarifies requirements; it does not approve implementation automatically. Use the final decision section to identify the reviewed version and explicit authorized scope.

Answer:

____________________________________________________________

## Review disposition

Identify the reviewed package and your actual decision. Clarification answers may be returned without implementation approval. Production migration, deployment and merge require separate authorization.

Reviewed version / date:
Reviewer name / role / approval authority:
Decision: CLARIFICATION ONLY, REVISE AND RETURN, or EXPLICIT APPROVAL OF SCOPE BELOW:
Approved scope, exclusions and conditions (if explicitly approving):
Remaining blockers, deferred items and attachment references:
Actual approval wording and date, if any:
