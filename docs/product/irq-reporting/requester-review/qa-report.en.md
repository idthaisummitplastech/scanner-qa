# IRQ requester explanation pack QA

9 November 2026 | Explanation version 0.2 | Draft for review, not implementation approval

## Observed checks

- Four PDFs: EN/ID explanation packs are 16 pages each; EN/ID questionnaires are 10 pages each with 28 fields. Markdown sources are provided in both languages.
- Reconciling the prompt with technical PRD v0.2 identified repair formulas, structured defects, cross-session drafts, a 24-hour correction window, four role names, and importing all history as unresolved. The revised pack labels them conditional; P01–P03 identify additional prompt proposals needing scope decisions.
- A separate editorial pass found Markdown table formatting, standalone numbering, account/import branching, and technical terminology concerns. The three structural issues were corrected; some technical terms remain with explanations/context and IT assistance for the questionnaire. [Evidence](review-editorial.md).
- FR01–FR14, AC01–AC12, RU01–RU07, F01–F04, and Q01–Q24 align across languages. RU identifies requester scenarios, separate from existing technical U01–U22. Content review found no intentional scope difference. Automated ID and locale-key parity checks passed; no independent requester terminology validation has occurred.
- All 52 PDF pages were rendered with PyMuPDF. All contact sheets and detailed flow, acceptance, questionnaire, and filled-field samples were visually inspected; no clipping/overlap was found in detailed samples or pagination anomaly in contact sheets. Word-bound checks found no text outside pages. PDF screenshots are visual summaries; use HTML for screen detail.
- Both questionnaires have Q01–Q24 and 4 reviewer fields: canonical fields match 28 Widgets, normal appearances exist, and all initial values are blank. Fill–save–readback on temporary copies confirmed 56 field/widget values. Filled-page samples in both languages were rendered and inspected.
- Six HTML pages were checked in isolated headless Chrome: 1440, 768, and 390 pixels in EN/ID (36 combinations). No document overflow, missing locale keys, browser exceptions, or external HTTP requests were observed. Main form/mobile guide and desktop screenshots were visually inspected. Not every screen section was manually inspected in every combination.
- Language checks: first-use English, 10 switches preserve values/input identity/control count, preference after reload/navigation, and graceful unavailable-storage behavior. The skip link is keyboard reachable. This is not a complete accessibility audit.

## Commands and evidence

`python build_review_pack.py`; `python build_mockups.py`; `node verify_preview.cjs`; existing PDF Python runtime ran `build_pdfs.py`; Python with PyMuPDF/pypdf/Pillow ran `verify_documents.py`. Script paths are relative to this folder. The PDF marker ran once with edit / 4 outputs before authoring. BMAD resolvers, graph identity/freshness/coverage, and Sidebar/CSS/manifest source inspection were read-only.

[preview-verification.json](preview-verification.json), [document-verification.json](document-verification.json), and [pdf-verification.json](pdf-verification.json) preserve structured results. Best-effort graph coverage recorded no gap for five paths; this does not establish repository completeness. Tracked-file baseline and final hygiene checks are recorded in `handoff-verification.json`.

## Verification limits

Mockups are static designs with a local language selector. Business controls are intentionally disabled; actual filtering, submissions, authorization, transactions, retries, imports/exports, barcodes, and draft storage were not implemented or tested. AC/UAT are plans, not software test results. No application lint/build/unit/integration/E2E, benchmarks, database connections, migrations, production import, deployment, or merge ran. No application dependencies were added. Initial shell sandbox and node_repl startup failed; local workspace-scoped processes ran through approved automatic escalation. Rendering used existing runtimes without installation.

Task-owned renders, filled test PDFs, and scratch files are cleaned after inspection; example screenshots under `pdf/assets`, generator/verification scripts, and result JSON are retained as reusable deliverables. Pre-existing files are not broadly cleaned. Requester requirements and implementation approval remain open.
