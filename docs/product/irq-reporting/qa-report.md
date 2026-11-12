# Documentation QA report

2 November 2026 (Asia/Jakarta) | IRQ Reporting v0.2 | English (EN) | Bilingual planning verified; implementation not started

## 1. Outputs and scope

Complete English/Indonesian counterparts cover the PRD, flows, UI proposal, data mapping, technical plan, implementation prompt, UAT, questionnaire, index and approval record. Business scope and unapproved implementation status are unchanged.

| Canonical PDF | EN pages | ID pages |
| --- | --- | --- |
| Requester review pack | 17 | 18 |
| Interactive questionnaire | 10 | 10 |
| Engineering handoff | 9 | 9 |

The six canonical PDFs total 73 pages. Each questionnaire has Q01-Q24 and 32 fields. Three unsuffixed PDFs intentionally remain byte-identical latest English copies for existing tabs/links. Explicit .en.md/.id.md sources accompany them; unsuffixed sources remain English copies except the bilingual README. source-analysis.json is shared evidence; literal source values/identifiers are preserved.

## 2. Actual checks in this revision

| Check | Observed evidence |
| --- | --- |
| Translation | Read original sources and reviewed complete Indonesian equivalents for scope, formulas, assumptions, permissions, failure paths and approval boundaries. Source labels and code/API identifiers intentionally remain literal. |
| Parity | Checked 10 document pairs before this QA: matching IDs and section counts, no language-exclusive numbers, matching API endpoint strings and Mermaid edge topology. Q01-Q24 have matching requirement references. |
| Version and completeness | Both languages identify v0.2 / 2 November 2026; PDF locales are en-US/id-ID. Text extraction confirmed FR01-FR14, AC01-AC12, Q01-Q24 and U01-U22 in appropriate PDFs; no dummy answers or replacement glyphs. |
| Rendering | Poppler rendered all 73 pages; reviewed all contact sheets and enlarged flow, UI, decision and filled-form examples. Corrected an isolated final prompt line and rechecked. No observed final clipping/overlap; pdfplumber found no characters outside page bounds. |
| Form integrity | Each questionnaire has 32 blank canonical fields, 32 matching page Widgets, valid rectangles and normal appearance streams. Names match between languages; instructions/tooltips are translated. |
| Save/reopen test | Filled all 32 fields per language in temporary copies, saved and reopened. All 64 canonical/widget values matched input, with normal appearances. Rendered and inspected a filled sample per language. Delivered forms are blank and interactive. |
| Existing work | Compared 96 tracked hashes to the task baseline: 0 changed. Existing UserManagement.tsx diff remains 7 additions / 3 deletions; .vscode/ and docs/qa/ preserved. |
| Sources and ignore | Rechecked 3/3 workbook SHA-256 hashes unchanged. git check-ignore confirmed server/.env and client/dist examples ignored, Indonesian source/PDF deliverables trackable. No .gitignore change. |
| Compatibility | Three unsuffixed PDFs match their English counterparts byte for byte; existing paths now contain v0.2. |

Commands actually used: bundled Python running tmp/pdfs/irq-bilingual/build.py and verify.py; bundled Poppler pdftoppm, pypdf, pdfplumber and Pillow; git diff --stat, git status --short, git check-ignore --no-index and SHA-256 comparisons. The PDF marker ran once with edit / expected-output-count 9. Temporary scripts, renders, filled PDFs and logs were cleaned after verification. verification-results.json retains useful structured evidence without dummy answers.

## 3. Earlier evidence retained

Version 0.1 inspected manifests, relevant route/auth/user/db/scanner source, README, deployment and prior QA. codebase-memory queries and path coverage covered 12 evidence paths with no recorded gaps, supplemented by source reads; graph evidence remains best-effort and partial client/index.html coverage was not relied on. Those structural calls were not repeated for translation only.

Read-only openpyxl analysis covered 3 workbooks, populated rows, candidate options, quantity/date anomalies and selected formulas. No workbook save/recalculation occurred; an unsupported data-validation extension warning was recorded. Earlier verification covered 36 English PDF pages and 32 fields; current output counts above supersede those document counts.

## 4. Limitations

- Original dashboard access attempts failed; exact visuals, source configuration and parity remain unknown (Q04). Only two form images were supplied; full branches/options require Q03.
- Repair semantics, catalog conflicts, date outliers, source overlap and permissions remain unanswered. Translation does not resolve requirements or grant approval.
- Business numbers retain source notation for comparison. Some source labels, data and identifiers intentionally remain untranslated. Independent requester terminology approval has not occurred.
- PDF save/reopen and rendering do not verify every viewer. Use a form-capable viewer, save and return either language version; use ID-labelled attachments for long answers.
- UI concepts are static. No application UI, barcode device, API, DB transaction or responsive/runtime journey was implemented or tested.
- No application lint/build/unit/integration/E2E tests, benchmarks, production connection, import, migration or deployment ran. UAT is a plan; no zero-bug or latency guarantee is made.

## 5. Next gate

AC01-AC12 remain proposed, unexecuted software acceptance criteria. This QA verifies documents only. Complete either language questionnaire; the same IDs map answers to both versions. Resolve blockers, synchronize documents and explicitly approve the reviewed scope/version before coding. Both approval logs correctly record no implementation approval.
