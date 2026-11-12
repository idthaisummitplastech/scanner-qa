# Stage 2 technical plan and status

Version 1.0 · 9 November 2026 · scope [approved](approval.en.md); implemented for review.

1. [x] Migration AC: catalog of five roles, separate permission namespaces, six legacy menus and seven unavailable future menus. SQL003 adds access schema, stable area-scope references and account status. Runner uses transaction/lock/checksum/history, SELECT-only dry-run, idempotent seed and rollback refusal when configuration changes.
2. [x] Preservation AC: only role_id is mapped for legacy admin/operator accounts; unknown roles are reported. Legacy fields remain intact. Existing writers keep role_id/role text consistent; unchanged legacy role text preserves dynamic assignments. DB Employee ID/workstation policies validate new accounts/assignments.
3. [x] Authentication AC: separate access repository, current active DB state on every request, compatible permission/menu guards. MFA-pending tokens, disabled users/roles and DB failure are rejected. Existing JWTs remain compatible as identity only for in-scope protected endpoints.
4. [x] Log AC: own access forces assignment, unassigned accounts see empty results; all access spans workstations; server export permission; default20-row pagination and deterministic ordering.
5. [x] Landing AC: password/MFA login selects first available menu or profile; mandatory password changes use protected profile. Indonesian profile, authorized menus rendered within existing navigation, single in-flight login guard. Dynamic role/import UI remains deferred.
6. [x] Legacy template AC:409 retirement guidance without processing Excel passwords. Retired template downloads are also stopped.
7. [x] Verification: explicit access mocks for legacy suites, new auth/scope tests and unique PostgreSQL _test schemas. Full tests, typecheck/build, lint and protected-file hash. [QA](qa-report.en.md) separates observed evidence and limitations.

Implementation follows existing TypeScript/Express function modules: data repository, pure rule catalog and separate middleware. Additional class/inheritance abstractions are unnecessary for stateless queries and handlers; responsibilities remain cohesive and compositional. No framework/dependency changes.

The application-controlled login target of≤1 second remains a product goal, but production p95, concurrent load, external-provider latency, cold starts and hosting limits were not measured in Stage2. Local tests are not production performance claims. Evidence uses five fixture accounts; larger-volume verification requires a representative workload. Migration transactions are explicit operations outside interactive requests.

Final verification on10 November 2026:130 server tests and7 browser scenarios passed; review findings were resolved or recorded as Stage3 work. Actual-account dry-run was read-only; no application-database apply/down ran.
