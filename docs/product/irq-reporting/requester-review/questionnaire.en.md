# Requester questions

0.2 | 2026-11-09 | DRAFT FOR REVIEW — NOT APPROVED FOR IMPLEMENTATION

Complete questionnaire.id.pdf or questionnaire.en.pdf; both use the same Q01–Q24 IDs. Answers may use either language. Priorities: repair meaning (Q05/Q06), roles/account import (Q08/Q22), form/defects (Q03/Q16), overnight dates (Q07), catalog (Q10/Q21), drafts/corrections (Q14/Q15), and history (Q17). Dashboard, export, devices, performance, and ownership also need decisions.

Current status: no implementation approval. A completed questionnaire or agreement with the appearance does not approve all requirements. Reconcile answers, then present the final version/scope for explicit approval. Production migrations and deployment need separate authorization.

Core blockers: Q05/Q06 (repair and recheck meaning), Q08/Q09 (authorization and identity), and Q13 (submission policy). Release-appropriate scope/form/device decisions Q01–Q04/Q07/Q10–Q12 and approval Q23/Q24 are also required. Q14–Q22 block their related features when included. If unknown, answer “undecided”; use the same IDs for longer attachments.

## Q01. Application to extend

Affected requirements: C01, AC01, T02

Is this System-QGate repository the correct application? Who owns it, which revision applies, and where is the test environment?

Answer / decision / owner:

____________________________________________________________

## Q02. Initial rollout areas

Affected requirements: FR01-FR04, AC08

Which areas/plants/departments use the first release? KIIC only? Explain supplier-area access and GIIC labels.

Answer / decision / owner:

____________________________________________________________

## Q03. Complete form

Affected requirements: C04, FR02, FR05, FR13

Attach all form pages and branches. Which fields are required/optional? Which choices change with inspection type or area?

Answer / decision / owner:

____________________________________________________________

## Q04. Trusted dashboard reference

Affected requirements: C07, FR10, AC07

Provide all dashboard screenshots, sources for each figure/chart, formulas, and one period with checked totals.

Answer / decision / owner:

____________________________________________________________

## Q05. Meaning of OK, NG, and repair

Affected requirements: FR06, FR10, AC02, AC03, AC07

Does repair belong to NG in the same report, an earlier report, or a separate outcome? For OK 22, NG 5, repair 3, what final figures are correct? Are all-zero rows allowed and what quantity limits apply?

Answer / decision / owner:

____________________________________________________________

## Q06. Repeat inspections

Affected requirements: FR10, AC07

Are initial and repeat inspections counted together or separately? How should one item avoid being presented as several unique items?

Answer / decision / owner:

____________________________________________________________

## Q07. Dates and overnight shifts

Affected requirements: FR02, FR10, AC07

Which working date applies across midnight? State shift times, time zone, allowed past/future dates, and how unusual historical dates should be handled.

Answer / decision / owner:

____________________________________________________________

## Q08. Who may do what

Affected requirements: FR01, AC08

Approve/change role names and rights to create, view, export, correct, and manage references, accounts, roles, menus, and areas. Give plant/area limits per role. The four-role structure remains proposed.

Answer / decision / owner:

____________________________________________________________

## Q09. Inspector identity

Affected requirements: FR01, FR02, FR14

Must the inspector always be the signed-in account? If reporting for others is allowed, who may do so and what evidence is needed? Who decides which historical names identify the same person?

Answer / decision / owner:

____________________________________________________________

## Q10. Catalog and duplicate part numbers

Affected requirements: FR03, FR04, AC04, AC12

Which catalog is approved/active and who owns it? How should identical part numbers with different areas/suppliers/models be selected, including inactive references and area mappings?

Answer / decision / owner:

____________________________________________________________

## Q11. Barcode and devices

Affected requirements: FR04, AC04, AC11

Provide raw barcode examples, including ambiguous ones. Are devices USB scanners, manual input, or cameras? State code format, terminators/prefixes, and alias rules.

Answer / decision / owner:

____________________________________________________________

## Q12. Repeated parts

Affected requirements: FR05, FR07, AC02, AC05

May the same part appear twice in one submission/day/shift? Keep rows separate or combine them? Are lot, line, or reason fields needed?

Answer / decision / owner:

____________________________________________________________

## Q13. Submission limits and behavior

Affected requirements: FR05-FR08, AC02, AC03, AC05

Approve 50 parts or specify another maximum, quantity/remarks limits, review, and receipt. If one row is invalid, reject everything or store valid rows?

Answer / decision / owner:

____________________________________________________________

## Q14. Drafts and shared PCs

Affected requirements: FR08, FR13, AC05, AC06

Must input survive reload, logout, device changes, or disconnection? Store on-device or per account on the server? Define retention, shared-PC privacy, and unavailable-storage behavior.

Answer / decision / owner:

____________________________________________________________

## Q15. Corrections and approval

Affected requirements: FR09, FR14, AC07

Who may correct/cancel, for how long, and are reasons/staff review needed? Must reports be approved before appearing on the dashboard? Do not assume a final 24-hour window.

Answer / decision / owner:

____________________________________________________________

## Q16. Defect details

Affected requirements: FR05, FR10, AC07

Must operators enter NG type, quantity, repair per type, and sub-part? Can one item have multiple defects? How should details reconcile with totals, and which NG list/groups are approved?

Answer / decision / owner:

____________________________________________________________

## Q17. Historical data to import

Affected requirements: FR03, FR10, AC12

Should history be imported? Define authoritative workbooks/sheets, periods, cutoff, overlaps, control totals, correction owner, and missing/unmatched part or inspector handling.

Answer / decision / owner:

____________________________________________________________

## Q18. Dashboard contents and refresh

Affected requirements: FR10, AC07, AC10

Choose charts/filters, available detail views, default period, targets/alerts, and refresh behavior. Is manual Refresh enough or what interval is needed? Provide a trusted result example.

Answer / decision / owner:

____________________________________________________________

## Q19. Exports

Affected requirements: FR11, AC07, AC09

Which Excel columns/sheets, language, filters, and size/row limits are needed? Is application PDF export required? Who may export and which sensitive data is excluded?

Answer / decision / owner:

____________________________________________________________

## Q20. Performance and environment

Affected requirements: AC10, technical plan

Confirm hosting/IIS/Node/PostgreSQL, HTTPS, timeout/proxy limits, expected data/concurrency, network, and devices. Review proposed PRD performance targets; these are not measurements.

Answer / decision / owner:

____________________________________________________________

## Q21. Part information

Affected requirements: FR03, FR10, AC07, AC12

Which source columns provide name, model, status, manufacturer, customer, supplier, and DELIVERY BY? May values be blank? Do master changes update historical displays or preserve snapshots?

Answer / decision / owner:

____________________________________________________________

## Q22. Accounts, roles, and account import

Affected requirements: FR01, AC01, AC08; P01–P02

Who manages accounts/roles/menus/areas and active-session changes? Approve/reject dynamic roles, active-role dropdowns, current account Excel templates with active roles, preview/duplicate errors, and old-template handling. Preserve MFA/password changes and existing account access.

Answer / decision / owner:

____________________________________________________________

## Q23. Appearance, language, and devices

Affected requirements: FR12, AC06, AC11

Review mockups, branding, density, accessibility, UAT devices/browsers, and terminology reviewer. User rule: English default + Indonesian for new features; the attachment’s Indonesian-only request is not the adopted decision. Confirm camera scope.

Answer / decision / owner:

____________________________________________________________

## Q24. Ownership and decisions

Affected requirements: FR14, release gate

Who owns requirements/data and approves testing and implementation? Define report/audit/draft retention, sensitive-data access, blockers, and deferrals. Answers do not automatically authorize coding.

Answer / decision / owner:

____________________________________________________________

## Review record

Name, position, and authority:

Version and documents reviewed:

Decision: clarification only / revise / explicit approval with scope:

Scope, exclusions, conditions, open decisions, and actual approval wording (if any):
