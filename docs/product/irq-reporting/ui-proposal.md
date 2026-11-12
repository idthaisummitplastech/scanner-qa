# UI proposal

Language: English (EN)
Version 0.2 | 2 November 2026 | Concept for review; no working UI has been implemented

## 1. Direction and navigation

Extend the existing teal/slate visual system, typography and layout rather than replacing it. Use light surfaces, restrained teal primary actions, consistent spacing and readable density. Preserve the current theme behavior. OK, NG and repair use labels plus color; red is never the only signal.

Proposed navigation adds IRQ Reports and IRQ Dashboard, with IRQ Master Data for authorized administrators. The existing Scanner, Dashboard, Logs, Videos, Computers and Users destinations remain intact. Existing user management gains staff and scoped permissions through narrow changes, not a parallel user database.

English / Bahasa Indonesia is visible in the new feature header and keyboard accessible. The selector applies to the new IRQ surfaces and approved shared additions. Legacy screens retain current localization scope; the selector must not imply complete translation of unrelated screens.

## 2. Operator entry and review

Desktop: a compact shared-context section above a repeatable table. Columns: Part, Method, Initial OK, Initial NG, Instant Repair, Remarks, row action. The part selector shows a description and model below the part number; a separate scan control targets the active row. Keep a clear Add part action and a persistent, non-obscuring footer with row count, raw sums and Review report.

Tablet/mobile: each part becomes a numbered card, keeping visible labels and quantities together. Context fields stack; action buttons remain reachable without covering errors. Do not force an entire wide grid into a 390px viewport. Avoid a giant dropdown containing all catalog rows: support search, keyboard navigation, result counts and context disambiguation.

The review screen shows context and each entered line, highlights invalid values and offers Back to edit and Submit report. The final action shows a pending state and is guarded against repeated activation. On confirmed success, display the receipt and View report / New report actions. On uncertain status, display Checking submission with a safe retry/status path, keeping the payload unchanged.

<!-- figure:operator -->

Illustrative report: two rows have OK/NG/repair of 12/2/1 and 10/3/2. Footer shows raw sums 22/5/3. Derived totals and rates await metric approval. Part A and Part B in the concept are placeholders, not a new master catalog.

## 3. Dashboard

Header: IRQ Dashboard, selected working-date range, language selector, Refresh and Export. Filter bar: shift, type, area and searchable part, with additional filters in an accessible expandable section. Filters have explicit Apply and Reset actions; loading preserves the last result with a clear updating state.

KPI cards: initial OK, initial NG, instant repair, and inspected only when its formula is approved. Below: trend over time, comparison by area/inspection type, and top parts by initial NG. Add defect Pareto only if structured defect reporting is approved. Each visual supports an equivalent readable table and a filtered drilldown.

<!-- figure:dashboard -->

No target line, traffic-light threshold, comparison percentage or real-time claim is invented. The dashboard reference could not be opened, so the concept is an independent proposal pending requester screenshots and metric definitions.

## 4. Users and master data

Use the existing admin user page for operator/staff/admin selection and explicit scope assignment. Show the consequences before saving a role change. Do not expose password hashes, MFA secrets or unrestricted user lists to staff.

Master data presents server-paginated catalog rows and an import preview: valid, conflicting, inactive and rejected records with reasons. Preserve numbers as identifiers. Editing labels must not silently remap historical facts; use stable IDs plus historical snapshots/versioning as appropriate.

## 5. Interaction states and accessibility

| State | Behavior |
| --- | --- |
| Loading | Stable skeleton/indicator; retain form values and last successful filters. |
| Empty | Explain no matching reports or no part matches; provide safe reset/manual search. |
| Invalid | Summary links to each row/field; focus first error; preserve other valid input. |
| Forbidden | Explain lack of access; do not show protected data or unrestricted fallback. |
| Failed | Localized, actionable retry; no clearing data and no assumed transaction rollback. |
| Uncertain submit | Preserve operation ID; check status and safe replay; never create another receipt blindly. |
| Success | One receipt, clear confirmation and explicit next action. |
| Disabled | Explain why an action is unavailable, with accessible pending feedback. |

Target WCAG 2.2 AA for new surfaces: labels, visible focus, keyboard combobox/dialog navigation, polite status announcements, sufficient contrast and adequate target size. Restore focus after dialogs, avoid accidental Enter submission, allow long Indonesian text, and use locale-aware dates/numbers without changing stored values. Verify at 1440px, 768px and 390px after approved implementation; current concepts are static PDFs only.
