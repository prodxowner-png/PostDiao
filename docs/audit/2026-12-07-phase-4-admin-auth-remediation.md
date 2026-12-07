# PostDiao Technical Audit — Phase 4 Admin Authorization Remediation
Date: 2026-12-07

## Scope

Implemented a focused remediation for F-17 and the related admin bootstrap gaps identified in Phase 3. All changes are on `audit/full-technical-audit-2026-12-07`, PR #15, based on the audited main commit. No changes were made to Production, hosted databases, migrations, secrets, or deployment configuration.

## Changes implemented

### R-01 — Remove demo-header platform-admin authorization

Files:
- `src/lib/admin/authorization.ts` (new)
- `server.ts`

Implementation:
- Extracted the admin identity resolver into a pure, dependency-injected function.
- It reads only the Authorization Bearer header; `x-demo-mode` and request-body identity fields are ignored.
- Missing Firebase API key, missing/short Bearer token, invalid token, unverified email, and verification errors all fail closed.
- Admin status is derived only from the email returned by Firebase Identity Toolkit after token verification and the existing `isAdminEmail` allowlist check.
- Added `hasVerifiedAdminAccess()` as a defense-in-depth route guard that rejects demo identities even if a future resolver accidentally returns `isAdmin: true` with `isDemoAdmin: true`.
- Replaced the direct `admin.isAdmin` checks on all 27 previously identified route handlers with the shared verified-admin guard. The bootstrap route also uses the shared guard.

### R-02 — Close fail-open Admin bootstrap and owner claim

File: `server.ts`

- `GET /api/admin/bootstrap` now always requires verified platform-admin access. It no longer permits anonymous bootstrap data access when no active owner exists.
- `POST /api/admin/claim-owner` now requires verified platform-admin access and a verified admin email.
- Owner email is derived exclusively from the verified Firebase identity. Request-body email and the hard-coded fallback email are no longer accepted as identity sources.

### R-03 — Stop the frontend from invoking Admin APIs in Demo Mode

File: `src/components/views/OwnerAdminConsoleView.tsx`

- Removed emission of `x-demo-mode: 1` from Admin request headers.
- Admin bootstrap requests are stopped client-side when no signed-in user exists or Demo Mode is active.
- Removed the client-supplied fallback owner email from the owner-claim request.
- Demo Mode can no longer use the platform Admin Console. A separate synthetic-data-only demo experience has not been implemented; this is intentional fail-closed behavior.

### R-04 — Regression tests

Files:
- `src/lib/auth/admin-authorization.test.ts` (new)
- `src/lib/admin/authorization.ts`

Tests cover:
- Demo header without Bearer token is denied.
- Invalid Bearer token plus demo header is denied.
- Verified non-admin identity is denied.
- Verified allowlisted admin identity is accepted.
- Missing Firebase API key fails closed without attempting token verification.
- Route guard rejects a demo identity even when `isAdmin` is true.
- Route guard accepts a verified non-demo admin and rejects non-admin identities.
- Route guard denies an admin result when the demo-state field is absent.

The tests use an injected token-verification stub; they do not call the live Firebase Identity Toolkit. The final CI run reported 24 passing auth tests and 2 passing security tests.

## CI validation

GitHub Actions CI for PR #15 code commit `0a0aff09498b644a9533982b2bd552f774eda66e` completed successfully on 2026-12-07 (run #77):

| Check | Result |
|---|---|
| Auth regression tests | Passed — 24 tests |
| Security regression tests | Passed — 2 tests |
| TypeScript typecheck (`tsc --noEmit`) | Passed |
| Production frontend build (`vite build`) | Passed |

Build emitted existing non-blocking warnings about `__dirname` in `vite.config.ts` and a JavaScript chunk larger than 500 kB. They did not fail the build.

An earlier intermediate commit failed typecheck because the new test header type did not allow the `x-demo-mode` test property. The header type was corrected, and the final head commit CI above passed.

## Remaining limitations and risks

- This is not a full runtime integration test of every Express endpoint. The shared resolver and route guard are unit-tested; route-level HTTP tests for every payment/secret/admin endpoint remain recommended.
- The resolver continues using Firebase Identity Toolkit `accounts:lookup` as the existing server-side verification mechanism. A later hardening pass should consider Firebase Admin SDK token verification and explicit revocation/tenant checks if the deployment architecture supports it.
- Existing demo AI workspace authentication in `authenticateAiWorkspace` is separate from platform-admin authorization and remains a distinct F-13 remediation item.
- Other Phase 1/2 findings (unauthenticated publishing, billing, global provider token vault, OAuth state binding, durable audit log, and media privacy decision) remain open.
- No Production deployment was performed, and PR #15 remains open and unmerged.

## Safety statement

Only source code, unit tests, and audit documentation on the audit branch were changed. No Production data, database schema, migration, secret, or deployment was modified.
