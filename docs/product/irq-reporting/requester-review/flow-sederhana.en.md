# Daily work flows

System-QGate | 0.2 | 2026-11-09 | EN

> DRAFT FOR REVIEW — NOT APPROVED FOR IMPLEMENTATION

## F01 · Operator submits results

```mermaid
flowchart TD
  N0["Sign in"]
  N1["Enter shared information"]
  N2["Add parts"]
  N3["Review"]
  N4["Send once"]
  N5["Receive receipt"]
  N0 --> N1 --> N2 --> N3
  N3 --> D{"Valid input?"}
  D -->|No| N2
  D -->|Yes| N4
  N4 --> N5
  N4 -->|Response uncertain| C["Check status / retry safely with the same identity"]
  C --> N4
```

1. **Sign in:** Use existing login safeguards; choose Inspection Input when authorized.

2. **Enter shared information:** Choose working date, shift, inspection type, and area. Check the inspector.

3. **Add parts:** Search/scan and select the correct variant. Enter OK, NG, repair, and remarks; repeat for other parts.

4. **Review:** Check all rows. Add structured defects if that policy is approved (Q16).

5. **Send once:** Show progress and prevent repeated submission while pending. Correct marked fields if invalid.

6. **Receive receipt:** After success, show the receipt number; open the result in History.

## F02 · Staff monitors quality

```mermaid
flowchart TD
  N0["Open IRQ Dashboard"]
  N1["Choose filters"]
  N2["Read and inspect"]
  N3["Refresh / export"]
  N0 --> N1
  N1 --> N2
  N2 --> N3
```

1. **Open IRQ Dashboard:** Access follows permissions and scope.

2. **Choose filters:** Working date, shift, area, and part; extra filters await Q04/Q18.

3. **Read and inspect:** View OK/NG/repair and authorized filtered details. Derived formulas await agreement.

4. **Refresh / export:** Refresh retrieves successfully stored data. Export needs permission; periodic refresh remains undecided.

## F03 · Administrator configures access (P01/P02 proposal)

```mermaid
flowchart TD
  N0["Create a role"]
  N1["Check access"]
  N2["Assign accounts"]
  N3["Preview import"]
  N0 --> N1 --> D{"Choose account creation method"}
  D -->|Individual accounts| N2
  D -->|Account Excel import| N3
```

1. **Create a role:** For example Operator Assembly; choose allowed permissions, menus, and areas.

2. **Check access:** Ensure menus match permissions and preserve the last administrator’s access.

3. **Assign accounts:** Select an active role when creating/editing accounts. Alternatively download the latest account template.

4. **Preview import:** Upload the template; review valid/error rows and reasons before confirmation. Actual changes follow future implementation authorization.

## F04 · Corrections / historical import (conditional)

```mermaid
flowchart TD
  N0["Describe the need"]
  N1["Authorized review"]
  N2["Check results"]
  N3["Act after agreement"]
  N0 --> N1
  N1 --> N2
  N2 --> N3
```

1. **Describe the need:** Identify an incorrect receipt or the historical source and required period.

2. **Authorized review:** Corrections follow Q15; imports follow Q17. No automatic 24-hour edit window is approved.

3. **Check results:** Corrections are audited. Test imports without writing and reconcile with sources; do not silently overwrite conflicts.

4. **Act after agreement:** Real actions require the applicable policy and authorization; repeated imports need duplicate protection.

## 7. What happens when something goes wrong?

- **Invalid input:** Mark the field/row and explain the correction. Under the whole-submission proposal, nothing has been stored.

- **Unknown / ambiguous part:** Preserve values and ask for another search or correct variant selection; do not guess the first result.

- **Repeated Send activation:** Show progress and use the same operation identity for the same intent; test both UI behavior and stored effects.

- **Lost response / timeout:** Show “result uncertain”; check receipt status or retry safely instead of immediately creating a new submission.

- **Language change while editing:** Values, part rows, filters, and operations stay unchanged. Language controls never submit the form.

- **No data / access denied:** Show a clear message and next step. Do not display broken charts or unauthorized data.

- **Closed page / expired session:** Recovery across reload/logout is not promised yet. Decide draft location, retention, and shared-PC privacy through Q14.

Current status: no implementation approval. A completed questionnaire or agreement with the appearance does not approve all requirements. Reconcile answers, then present the final version/scope for explicit approval. Production migrations and deployment need separate authorization.
