# IRQ Inspection Feature Plan

System-QGate | 0.2 | 2026-11-09 | EN

> DRAFT FOR REVIEW — NOT APPROVED FOR IMPLEMENTATION

This document explains proposed additions to the existing System-QGate application. No programming knowledge is needed. Read the purpose, follow the daily work examples, then answer the questions relevant to your work.

References: IRQ technical PRD v0.2 (2 November 2026), prompt_fitur_form_role_dashboard_fix.md, and existing UI source. Coding instructions in the prompt are requirements material; the current request covers documents and mockups only. This explanation pack v0.2 corrects definite claims in explanation v0.1; business decisions remain open.

## Terms used in this guide

- **Part:** An item or component being inspected.

- **OK / NG:** OK: a result meeting the criteria. NG: a result not meeting them. The meaning of repair still needs agreement.

- **Dashboard:** A page summarizing figures and charts.

- **Role / permission:** A role groups access rights. A permission determines which action a person may perform.

- **Draft / receipt:** A draft is an unfinished report. A receipt is the reference number after successful storage.

- **Mockup / reconciliation:** A mockup is a design example. Reconciliation means checking results against source data.

- **Server / API / LAN:** A server processes application requests through an API. LAN means local network. A cold start is the first request after a service starts.

## Why is this feature needed?

According to the requirements material, operators complete Google Forms; results go to Google Sheets, are prepared in Excel, then summarized in Looker Studio. Repeated steps make figures, part selection, and defect records harder to trace. The proposal is to capture and report results in one application with traceable records.

- Operators enter shared information once for several parts.

- Authorized staff trace summary figures back to submission receipts.

- Administrators configure access groups without changing code for each new role.

- Existing scanner/SOP, workstation, scan logs, login, and MFA behavior remains protected.

## Proposed scope for agreement

- **Core proposal:** Multi-part form, part search/barcode using agreed devices, review before submission, receipts, history, filtered dashboard, authorized export, and English/Indonesian UI.

- **Additional prompt proposals:** Dynamic roles, menu and area selection, active-role dropdowns on accounts, dynamic account Excel templates, account import preview, and protection of the last administrator. These details are not fully covered in the technical PRD; Q08/Q22 decisions are required.

- **Conditional:** Structured defects/Pareto (Q16), imported history (Q17), corrections (Q15), drafts surviving reloads (Q14), barcode camera (Q11), and final-result formulas (Q05).

- **Outside the current request:** Application feature implementation, database changes, real migrations/imports, deployment, publication, and unrelated changes to existing features.

## Who does what?

The following four role names are proposals from the prompt. The technical PRD previously used Operator/Staff/Admin; final mapping and plant/area boundaries require Q08/Q22. A visible menu does not replace server permission checks.

- **Operator:** Create own reports and view own history in assigned areas. Dashboard and correction access follows the permission decision.

- **Supervisor / Staff:** View dashboard and history within scope; export/correct only when authorized.

- **QC Admin:** Proposed reference maintenance and data review; account/role administration is not automatically granted.

- **Super Admin:** Proposed role, menu, area, account, and account-import administration. Existing users must be mapped without losing access.

## Feature requirements in plain language

- **FR01:** Access follows the account, permissions, ownership, and area. Direct page/API addresses are still checked.

- **FR02:** Record working date, shift, inspection type, area, and inspector. The inspector is proposed to follow the account; reporting for others awaits Q09.

- **FR03:** Select parts from an approved catalog. The same part number may have area/supplier variants; historical data and conflicts are not merged arbitrarily.

- **FR04:** Search or scan a part. No match shows guidance; multiple matches require selection. IRQ scanning does not start SOP video playback.

- **FR05:** Add/remove part rows. Each has method, part, OK, NG, repair, and remarks. The proposed 50-row maximum needs Q13.

- **FR06:** Quantities are nonnegative whole numbers; blank is different from zero. The repair-to-NG relationship remains open (Q05).

- **FR07:** Review all rows before sending. Proposal: one invalid row rejects the entire submission, marks the errors, and preserves values for correction (Q13).

- **FR08:** The system uses one code to recognize retries of the same submission. Once it is stored successfully, the user receives a receipt. A retry must not create a second record. A timeout means an uncertain result; check status before resending.

- **FR09:** History shows receipt, working date, submission time, and details. Default 20 rows per page; proposed maximum 100. Corrections and change history follow Q15.

- **FR10:** The dashboard shows OK, NG, and repair totals separately. Filters/charts follow agreement; totals must not multiply when one part has several defect types.

- **FR11:** Authorized users can inspect and export results matching filters and access areas. Export contents/limits are defined in Q19.

- **FR12:** New features start in English and offer Bahasa Indonesia. Switching language preserves values, work context, filters, and pending operations.

- **FR13:** Provide guidance for empty/loading states, invalid input, connection failure, expired sessions, and denied access. Cross-session draft storage needs Q14.

- **FR14:** Keep actor, time, source, and change evidence under an approved retention policy; never log passwords.

### Additional prompt proposals — scope decisions needed

- **P01 · Q08/Q22:** Roles can be created/edited/copied/deactivated; administrators select permissions, menus, and areas. Prevent self-escalation and loss of the last administrator. Access changes must apply to active sessions under the agreed policy.

- **P02 · Q22:** New active roles appear in account selection and the latest Excel template. Templates use structured role lists, including more than 60 roles; inactive/outdated roles and duplicate accounts are reported before import.

- **P03 · Q09/Q10/Q17/Q21:** Administrators review reference data and possible duplicate inspector names. Account import differs from part/history import; each needs preview, validation, authorization, and results.

## Example figures: do not count repair twice

Discussion example, not production data: the following two rows total OK 22, NG 5, repair 3.

| Part | OK | NG | Repair |
| --- | --- | --- | --- |
| Part A | 12 | 2 | 1 |
| Part B | 10 | 3 | 2 |
| Total | 22 | 5 | 3 |

If repair belongs to the same initial NG population, inspected = 22 + 5 = 27; final OK = 22 + 3 = 25; remaining NG = 5 − 3 = 2. Do not add 22 + 5 + 3 as the inspected total. These are not final formulas: the existing analysis found 1,693 historical rows with repair > NG. The requester must explain the meaning through Q05/Q06 before formulas and validation are applied. With no data, percentages show “not available”.

## Visual direction and how to try it

Follow existing navy and teal colors, clear headings, short guidance, figure cards, and grouped forms. Desktop uses a sidebar; small screens use a compact link list that remains usable. Forms become one column and tables scroll within their panels. Design review targets: 1440, 768, and 390 pixels.

1. Open mockups/index.html. Choose a page and language using the controls at the top.

2. Explore Dashboard, Inspection Form, History, Roles, then Accounts & Import.

3. Example fields can be edited to assess readability. Business actions marked as examples are disabled; they do not store, filter, import, or export data.

4. Try the language selector; its preference is stored when browser storage is available. A page preserves entered values during language changes; navigation/reload does not save example form data.

## How will we judge the implemented feature?

- **AC01:** Relevant regression checks pass for existing scanner/SOP, workstations, logs, login, MFA, and access.

- **AC02:** Two example parts are stored under one receipt: exactly two rows; raw totals 22 / 5 / 3.

- **AC03:** Missing required values, negative/fractional quantities, inactive parts, and incorrect areas are rejected with localized guidance.

- **AC04:** Matching, unknown, and ambiguous scans behave correctly; they do not run SOP or automatically increase quantities.

- **AC05:** Repeated clicks/Enter, concurrent requests, and lost responses produce one batch per intent; legitimate new intents remain possible.

- **AC06:** All new text is available in EN/ID; switching preserves state/operations and preferences persist when storage is available.

- **AC07:** History, dashboard, details, and export match agreed calculations; NG details do not multiply row totals.

- **AC08:** Direct unauthorized access and wrong owner/plant/area are rejected, including export and part lookup.

- **AC09:** Growing lists use server search/filter/sort/pagination; default 20 with an enforced maximum.

- **AC10:** Measure performance targets with stated datasets and conditions; report unmet and unverified targets.

- **AC11:** Desktop 1440, tablet 768, mobile 390; keyboard, focus, errors, and long translations remain usable.

- **AC12:** Approved imports have preview, provenance, reconciliation, and repeat protection; no automatic production import.

### Performance targets for discussion, not measurements

Proposed test conditions: 100,000 inspection rows, 1,339 part labels, 20 concurrent users, LAN, warm application/database. Proposed p95 targets (95 of 100 requests): normal login ≤1 second; part lookup ≤300 ms API; history ≤700 ms API; one-month dashboard and 50-row submission ≤1.5 seconds API. Report MFA, network, and cold starts separately; preserve security. Actual hosting limits and volumes await Q20.

## Requester trial scenarios after implementation

- **RU01 · Operator:** Enter the two example parts, review/send, open receipt/history; verify raw totals 22 / 5 / 3 (AC02).

- **RU02 · Operator:** Omit a required field, enter invalid numbers, or select a wrong area/part; inspect guidance and absence of partial storage (AC03/08).

- **RU03 · Operator:** Rapid clicks, repeated Enter, slow connection/timeout, then status/retry; switch language before/during/after failure. Check stored record counts (AC05/06).

- **RU04 · Staff:** Filter dates/areas, inspect details, and export with permission; compare against a small dataset including multiple defects per part (AC07/09).

- **RU05 · Administrator — proposed:** Create Operator Assembly, limit area/menus, assign an account. Try denied URLs and access changes during an active session (P01, AC08).

- **RU06 · Administrator — proposed:** Download a template after creating a role; preview account import with inactive roles, duplicate accounts, old templates, 60+ roles, and a no-write dry run (P02).

- **RU07 · All roles:** Try both languages, keyboard, desktop/tablet/mobile, and preference after reload; run existing-feature regressions and performance measurements (AC01/06/10/11).

## What needs deciding next?

Complete questionnaire.id.pdf or questionnaire.en.pdf; both use the same Q01–Q24 IDs. Answers may use either language. Priorities: repair meaning (Q05/Q06), roles/account import (Q08/Q22), form/defects (Q03/Q16), overnight dates (Q07), catalog (Q10/Q21), drafts/corrections (Q14/Q15), and history (Q17). Dashboard, export, devices, performance, and ownership also need decisions.

Current status: no implementation approval. A completed questionnaire or agreement with the appearance does not approve all requirements. Reconcile answers, then present the final version/scope for explicit approval. Production migrations and deployment need separate authorization.
