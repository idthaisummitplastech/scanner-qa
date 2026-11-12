# IRQ requester review pack

Explanation version 0.2 | 9 November 2026 | Draft, not approved for implementation

Start with the [explanation PDF](pdf/irq-explanation-pack.en.pdf). The 16-page document explains purpose, scope, roles, requirements, sample figures, flows, failure handling, appearance, acceptance criteria, and trial scenarios in plain language.

1. Read the explanation PDF with the requester.
2. Open the [mockup guide](../mockups/index.html) in a browser and select English if necessary. Explore Dashboard, Inspection Input, History, Roles, and Accounts & Import. Files can be opened directly without a server.
3. Complete the [questionnaire PDF](pdf/questionnaire.en.pdf), save it, and return it. It has Q01–Q24 and 28 interactive fields including reviewer notes. The application owner/IT may help with technical questions; longer answers may be attached using the question IDs.
4. Answers will be mapped by ID, conflicts resolved, and documents synchronized. Implementation approval is recorded only when it explicitly names the reviewed version/scope.

Editable sources: [PRD](prd-sederhana.en.md), [flow](flow-sederhana.en.md), and [questions](questionnaire.en.md). The [complete Indonesian version](README.id.md) has matching scope, IDs, figures, and status. The [QA report](qa-report.en.md) distinguishes document checks from application testing.

Mockups follow the navy/teal colors in existing UI source; they do not reproduce an unverified reference dashboard exactly. All figures are illustrative. Fields can be edited, but business controls are disabled: no login, storage, data filtering, import, export, or API/database connection. Language switching preserves values on the same page; example inputs reset on navigation/reload. Language preference is stored when storage is available; navigation also carries the chosen language.

The existing technical PRD remains draft v0.2. P01–P03 in this pack are additional prompt proposals, not approved scope. Repair formulas, defect details, drafts, correction windows, role names, and historical import remain open decisions. The attached prompt is requirements material; its coding instructions were not treated as authorization.

The distribution ZIP includes PDFs in both languages, Markdown sources, and the mockup folder. Extract the entire ZIP; keep `mockups` and `requester-review` side by side so links work.

Maintainers: `build_review_pack.py` builds sources; `build_mockups.py` builds HTML/locales; `verify_preview.cjs` tests the browser and captures screenshots; `build_pdfs.py` renders PDFs using ReportLab; `verify_documents.py` checks/renders PDFs with PyMuPDF/pypdf/Pillow. Use existing runtimes without adding application dependencies. Follow the PDF skill and run its operation marker before PDF authoring in a new task. `content.json` is a generated snapshot; edit `COPY`/`QUESTION_PAIRS` in `build_review_pack.py` and regenerate.
