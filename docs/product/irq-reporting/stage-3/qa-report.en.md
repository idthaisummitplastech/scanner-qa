# Stage 3 QA

Version1.0 · 11 November2026 · status: verified within Stage3 scope; not applied to the application database. [Approval](approval.en.md) · [plan](technical-plan.en.md).

## Environment and isolation

Existing Node/Express/pg and React/Vite/Tailwind; local Windows PostgreSQL18.6. All tests/browser journeys use dedicated `qgate_stage3_74773343c9_test`, not the application database. Test uploads remain in task scratch. No deployment/staging/commit or videos.ts changes are authorized.

## Required verification matrix

| ID | Scenario | Status |
| --- | --- | --- |
| QA01 | 2a: new/renamed/inactive roles immediately reflected in dropdown; forged role_id rejected | Passed |
| QA02 | 2a: hidden-sheet/named-range workbook, Stop validation,60+roles,metadata/instructions | Passed; limits below |
| QA03 | 2a: invalid/inactive roles,file/DB duplicates,email/policies,prefix/formula and old templates | Passed; limits below |
| QA04 | 2a: no-write preview,user.import-only,upload/row limits,atomic commit | Passed; limits below |
| QA05 | 2b: role sidebar,denied URL/API,permission/no-menu warnings,parent visibility | Passed; limits below |
| QA06 | 2b: menu changes without relogin,critical role menu,repeated seed,new SA grants | Passed; limits below |
| QA07 | Role/user/menu anti-lockout/escalation,assigned/system roles,concurrency,secret-free audit | Passed; limits below |
| QA08 | Duplicate import/retry/lost response,receipt status,one-time passwords,first-login change | Passed; limits below |
| QA09 | Dashboard,Scanner,Folders/Videos,Logs,Workstations,Locked Station,legacy-user regression | Passed; limits below |
| QA10 | Browser Operator Assembly: role/scope/menus,user dropdown,template,preview/import,login | Passed; limits below |
| QA11 | Desktop/mobile UI,keyboard/focus,pending/error/empty,duplicate clicks,fixture performance | Passed; limits below |
| QA12 | Complete build/lint/tests,protected hash,diff/ignore,EN-ID parity,cleanup | Passed; limits below |

## Stage boundaries

For QA10, Inspection Input and History remain unavailable under the user's decision. Saved role selections can be inspected, but inspection-only login lands on Profile with inspection menus hidden. Part/NG input and Inspection Dashboard are not tested because they belong to Stage5/7. Assembly references come from the specification, not the unbuilt master. Production performance and physical scanners cannot be inferred from local fixtures.

## Final results

**151/151 tests across35 files passed, none skipped.** Includes real PostgreSQL2a/2b, menu hierarchy, ZIP/XLSX, concurrency/idempotency, anti-lockout/escalation, first-login password and rollback suites. Server/client builds passed. Server lint:0errors/89legacy-test no-explicit-any warnings; client:0errors/0warnings. Client build warns about an approximately1.2MB main bundle; bundle optimization was not expanded in this stage.

Maintained browser smoke: **13 scenarios passed** with API fixtures: password/MFA/fallback, live menus/denied URLs without relogin, duplicate clicks, response loss before/after writes, reopening dialogs, per-actor storage, definite rejection/re-upload, out-of-order role details, focus/Escape, inactive assignment and lockout confirmation. [Evidence](qa/fixtures/ui-verification.json).

Browser against real Express/PostgreSQL test backend: **10 steps passed**, with no API interception, page errors or server500s. [Evidence](qa/browser-results.json). Profile/role checked at1440×1000 and390×1000; mobile role scrollWidth390 with no body overflow. Management navbar provides a keyboard-scroll region; preview tables scroll horizontally. Keyboard verification focuses on new dialogs, not every legacy screen.

## Operator Assembly journey through login

1. Log in as fixture Super Admin; open Role Management and create Operator Assembly.
2. Select documented KIIC Assembly1stFloor scope, both account flags and Inspection Input/History menus. Missing-permission warning/auto-select work; double submit creates one role.
3. Role immediately appears in Create User; qa.assembly.direct is created through the extended existing page.
4. Download workbook through UI. Library verifies the role in veryHidden_Roles and D2 references named range ActiveRoles. Fill one qa.assembly.import row, obtain valid preview and commit.
5. Receive temporary password once, retain only in script memory, never reports/screenshots. Imported-user login succeeds, forces password change, then lands on Profile. Inspection menus remain hidden under Stage3 scope; /roles redirects to Access Denied.
6. Legacy operator login works; menu changes revoke/restore the same session without relogin. Dashboard, Folders/Videos, Logs, Workstations and manual Scanner open in browser; MATCH and Locked Station are checked. Fixture signed media200/unsigned403 APIs pass too.

Part/NG forms and Inspection Dashboard are not tested because they are outside this stage. Areas are agreed references; master/form scope enforcement remains Stage4/5.

## Commands, performance and review

Executed: npm --prefix server test through installed Vitest CLI/absolute server config-root and test environment helper; npm --prefix server run build/lint; npm --prefix client run build/lint; node client/scripts/access-smoke.cjs with existing Playwright/Chrome; access:administration:migrate CLI dry-run/apply on the test DB only. No new dependencies installed. [Repeat instructions](operations.en.md), [manifest/machine summary](verification-results.json).

Node22.22/PostgreSQL18.6 on Windows localhost,1,004accounts, concurrency1,20samples and3login warmups: HTTP login p9576ms,20-row user list p957ms, role list p955ms. Boundary ends after complete response body and includes DB/bcrypt, excluding browser rendering, WAN, cold starts and external providers. Not a production guarantee. Full2000-row imports were not benchmarked; hashing now precedes the administration lock, commit remains atomic and retries retain identity.

Three independent reviews are triaged individually in spec.en.md. Real findings were fixed: pre-parser XLSX resources (5MB ZIP,8MB per entry,24MB total and XML-node limits), expired receipts, import recovery/errors, preview values, stale role details, focus, lockout confirmation, CI duplicate preflight and rollback locks. The inactive-role finding was disproved by existing disabled options and browser-tested; bilingual UI was rejected because the main prompt requires Indonesian new UI. Technical EN/ID documents match. Unexpected API errors are not exposed verbatim per row.

## Integrity and limits

videos.ts SHA256 b516519100acf523e3a107325a379e8aa70446df32df5d9367fba257d22b2b05 remains, including the user's2addition/2deletion diff; unstaged. scan.ts, SQL003 and .gitignore match baseline. requireAdmin remains only a compatibility adapter for videos.ts; that file's JWT streaming exceptions remain and are not claimed as new DB guards for signed streaming. No original-DB apply, staging/commit/deployment or Stage4–8 work.

Screenshot/JSON evidence and maintained tests are retained. Helpers, trial workbooks, failure captures, scratch logs, QA backend and test database are cleaned after verification. Standard ignored builds remain available. Actual cleanup is recorded in verification-results.json.
