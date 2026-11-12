# User flows

Language: English (EN)
Version 0.2 | 2 November 2026 | Proposed - pending requester decisions

## 1. Operator journey

Actors: authenticated operator and API. Entry: new IRQ navigation item; the existing public scanner remains available under its current rules. Success: a stable receipt for one batch with several inspection lines.

```mermaid
flowchart TD
    A[Open IRQ Reports] --> B{Authenticated and authorized?}
    B -->|No| C[Existing login / MFA / password-change flow]
    C --> B
    B -->|Yes| D[Enter working date, shift, inspector, type and area]
    D --> E[Add part by searchable list or read-only barcode lookup]
    E --> F{Authorized active matches?}
    F -->|Zero| G[Keep row; correct scan or search manually]
    G --> E
    F -->|Several| H[Select explicit context / variant]
    H --> I[Enter method, OK, NG, repair and remarks]
    F -->|One| I
    I --> J{More parts?}
    J -->|Yes| E
    J -->|No| K[Review context, rows and raw totals]
    K --> L{All rows valid?}
    L -->|No| M[Show row errors and preserve draft]
    M --> I
    L -->|Yes| N[Submit once with stable operation ID]
    N --> O{Commit result?}
    O -->|Rejected / rolled back| M
    O -->|Uncertain timeout| P[Check receipt status / safe same-ID retry]
    P --> O
    O -->|Confirmed| Q[Show receipt; clear only confirmed draft]
    Q --> R[View report or start a new intentional report]
```

The shared context is entered once. Each new row has a stable client row ID and independent quantities. A row is not submitted by selecting a language, scanning a part, changing a filter or pressing scanner Enter. Removal of a nonempty row asks for confirmation or offers undo. Changing the shared context revalidates existing rows without silently erasing them.

Repeated scans update the selected row only after intentional lookup; they do not append duplicate rows, increase counts or call the legacy scan endpoint. Unknown/ambiguous barcodes never silently select another part. Camera scanning is conditional on device and secure-origin constraints (Q11).

## 2. Submission and recovery states

Draft -> validating -> ready for review -> submitting -> confirmed. Validation errors return to draft. Known rollback returns to an editable draft. A lost response enters outcome-unknown, retaining the payload and operation ID. Do not clear the draft, create a new key or suggest resubmission as a new transaction while outcome is uncertain.

Status reconciliation is bound to the authenticated actor and request hash. Concurrent attempts serialize under a database-backed unique operation constraint. Replayed success returns the original receipt. Same key plus altered payload returns conflict; a validated edited intent gets a new key only after the previous outcome is resolved. An operator may submit the same part again later as a legitimate new report.

If a session expires, follow existing authentication; restore a draft only under the requester-approved draft policy. A user/scope change must not expose another operator's persisted draft on a shared workstation. A 403 never falls back to unrestricted reporting. A 429 gives recoverable feedback and does not allocate a new transaction automatically.

## 3. Staff reporting journey

```mermaid
flowchart TD
    A[Open IRQ Dashboard] --> B[Check reporting scope]
    B --> C[Select working-date range and filters]
    C --> D{Authorized data available?}
    D -->|No records| E[Explain empty filters and offer reset]
    E --> C
    D -->|Fetch failed| F[Keep filters; show retry]
    F --> C
    D -->|Yes| G[Read approved KPI totals and trends]
    G --> H[Open chart drilldown]
    H --> I[Server-paginated inspection lines]
    I --> J[Inspect receipt and provenance]
    G --> K[Export authorized filtered data]
```

The dashboard uses inspection lines as the quantity grain; optional defect breakdown is separately aggregated by line ID. It displays the working-date filter and last successful data refresh. Results for different inspection types do not imply unique parts unless that metric is explicitly approved. Export uses the same filters and authorization, and states whether all filtered rows or an approved bounded selection is included.

## 4. Admin and catalog journey

Entry: existing admin user management plus a proposed IRQ master-data page. Admin defines approved roles/scopes, previews an Excel catalog, reviews ambiguous labels/part variants and invalid rows, then explicitly commits approved master data. Import provenance and inactive versions remain traceable. Re-importing a source must not create duplicates. Importing historical inspection facts is a separate approved operation with reconciliation; uploading the three workbooks is not a signal to merge them.

Staff access to the new dashboard does not open the existing admin-only scan dashboard, video management, user management or computer management. Role changes follow an explicit session refresh/revocation policy (Q22).

## 5. Language and correction paths

English is the initial new-feature language without a saved preference. A visible English / Bahasa Indonesia selector changes translated presentation in place. The operator keeps all rows, focus context, quantities and pending submission state; the API receives canonical IDs and values. Unsupported storage falls back safely without blocking the workflow.

Committed-record correction is intentionally pending Q15: requester must select direct audited edits, amendment/void records, or staff-reviewed requests. No draft flow here authorizes silent deletion or a mandatory approval queue. If corrections are included, dashboards and exports must apply the approved current/void policy consistently while preserving an audit trail.
