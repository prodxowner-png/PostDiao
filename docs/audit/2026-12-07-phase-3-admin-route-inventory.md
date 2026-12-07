# PostDiao Technical Audit — Phase 3 Admin Route Inventory
Date: 2026-12-07

## Scope and method

Static review of `server.ts` on branch `audit/full-technical-audit-2026-12-07`, plus the exact `resolveVerifiedAdmin` helper and `src/lib/admin/store.ts` owner-bootstrap implementation. This phase inventories every call site of the shared admin helper and distinguishes the confirmed authentication bypass from weaker bootstrap/profile-integrity issues.

No application source, database, migration, secret, deployment, or Production environment was changed. This document is audit evidence only.

## Executive result

**Admin authorization remains a Critical / Blocking Production issue.** `resolveVerifiedAdmin` accepts `x-demo-mode: 1` as platform-admin authorization whenever the Authorization header is absent. It does not require a non-production environment or a server-side demo feature flag. The returned `isDemoAdmin` value is not used as a deny condition by the privileged handlers.

The frontend itself intentionally emits this header: `src/components/views/OwnerAdminConsoleView.tsx` builds admin request headers by sending a Firebase Bearer token only when `user && !isDemoMode`; otherwise it sends `x-demo-mode: 1`. The same headers are used for loading the full admin bootstrap and payment approval actions. This confirms the bypass is an active application code path for Demo Mode, not merely an externally guessed header.\n\nThe helper is used by 30 route handlers. Of these:
- 27 handlers explicitly gate access using `admin.isAdmin` (and therefore inherit the unauthenticated demo-header bypass).
- `GET /api/admin/bootstrap` uses a conditional gate that also accepts the bypass; if no active owner exists, its condition permits anonymous access even without the demo header.
- `GET /api/admin/me` returns the helper result without requiring authentication; this is an information/behavior disclosure rather than a privileged mutation.
- `POST /api/admin/claim-owner` calls the helper but does not enforce its result before calling the owner-claim store function.

## F-17 — Critical / P1 / Blocking: Demo header bypass reaches the entire platform-admin surface

### Exact authorization helper behavior

In `server.ts`, `resolveVerifiedAdmin(req)` behaves as follows:
1. If an Authorization Bearer token is present and Firebase verification succeeds, it checks the verified email against `isAdminEmail`.
2. If the Bearer token is absent, `x-demo-mode: 1` returns `{ isAdmin: true, email: 'demo-owner@postdiao.app', isDemoAdmin: true }`.
3. There is no `NODE_ENV` guard or server-side feature flag on this demo branch.
4. If a Bearer token is present but invalid, it fails closed; the bypass is specifically reached when the Bearer header is absent.
5. The route handlers generally test only `admin.isAdmin`; they do not reject `admin.isDemoAdmin`.

### Confirmed route inventory

The following routes call this helper and therefore inherit its behavior:

| Route | Handler behavior after helper | Exposure |
|---|---|---|
| `GET /api/admin/me` | Returns admin identity flags | Unauthenticated demo identity disclosure |
| `GET /api/admin/bootstrap` | Conditional denial only when no admin AND an active owner exists | Demo header passes; if no active owner, anonymous bootstrap data access is also possible |
| `GET /api/admin/payments` | Checks only `isAdmin`; lists slips with `demoOnly: false` | Real payment-slip data exposure |
| `POST /api/admin/payments/:id/approve` | Checks only `isAdmin`; approves or rejects payment in the action body | Unauthorized financial-state mutation |
| `POST /api/admin/payments/:id/reject` | Checks only `isAdmin` | Unauthorized financial-state mutation |
| `POST /api/admin/users`, `PATCH /api/admin/users/:id`, `DELETE /api/admin/users/:id` | Checks only `isAdmin` | User/profile mutation and deletion |
| `POST /api/admin/plans`, `PATCH /api/admin/plans/:id`, `DELETE /api/admin/plans/:id` | Checks only `isAdmin` | Entitlement/plan configuration mutation |
| `POST /api/admin/promos`, `PATCH /api/admin/promos/:id`, `DELETE /api/admin/promos/:id` | Checks only `isAdmin` | Promotion configuration mutation |
| `POST /api/admin/post-jobs`, `PATCH /api/admin/post-jobs/:id`, `POST /api/admin/post-jobs/:id/retry`, `POST /api/admin/post-jobs/:id/cancel`, `DELETE /api/admin/post-jobs/:id` | Checks only `isAdmin` | Post-job creation, modification, retry, cancellation, deletion |
| `POST /api/admin/ai-prompts`, `PATCH /api/admin/ai-prompts/:id`, `DELETE /api/admin/ai-prompts/:id` | Checks only `isAdmin` | AI prompt/configuration mutation |
| `PATCH /api/admin/settings/:key` | Checks only `isAdmin` | System setting mutation |
| `POST /api/admin/secrets`, `PATCH /api/admin/secrets/:id`, `POST /api/admin/secrets/:id/reveal`, `POST /api/admin/secrets/:id/test`, `DELETE /api/admin/secrets/:id` | Checks only `isAdmin` | Secret creation, modification, plaintext reveal, connection test, clear/delete |
| `GET /api/admin/audit-logs` | Checks only `isAdmin` | Admin audit data disclosure |

The financial routes are especially sensitive: the payment list explicitly requests non-demo slips, and approve/reject handlers do not apply a demo-only record boundary when the helper returns demo-admin status.

### Impact

A remote unauthenticated caller who can reach the Express API can omit Authorization and send `x-demo-mode: 1`. This passes the shared platform-admin gate. The impact is not limited to preview/demo data: the route implementations include real payment slips, secrets, system settings, user/plan/promo administration, and post-job operations.

### Required remediation

- Remove demo authorization from `resolveVerifiedAdmin`; this shared helper must return non-admin unless a valid Firebase ID token is verified and its verified email is allowlisted.
- Do not use a request header as an authorization credential.
- If demo payment preview is required, implement a separate route with a strict synthetic-data-only service boundary. It must not call real payment review functions or expose secrets/settings/user administration.
- Enforce demo behavior only with a server-side flag and only outside production.
- Add integration tests for every privileged route in a table-driven suite: no token + demo header, invalid token + demo header, valid non-admin token, valid allowlisted admin token. The first three must be denied on all privileged routes.
- Add explicit negative tests for payment approve/reject and secret reveal.

**Blocking:** Yes. Do not deploy this authorization helper to a public Production environment until fixed and regression-tested.

## F-18 — Medium / High integrity risk: Owner-claim endpoint trusts request identity and bypasses helper result

### Evidence

- `server.ts` `POST /api/admin/claim-owner` calls `resolveVerifiedAdmin(req)` but never checks `admin.isAdmin` or requires a verified identity.\n- `src/components/views/OwnerAdminConsoleView.tsx` sends `x-demo-mode: 1` in Demo Mode and submits `user?.email || 'b.b.thodsawat@gmail.com'` as the claim email.
- If the helper returns no email, the route accepts a caller-supplied `req.body.email`; otherwise it falls back to a hard-coded owner email.
- `src/lib/admin/store.ts` `claimInitialOwnerAdmin()` accepts the email as an ordinary string and changes the matching in-memory profile to owner-admin attributes, then writes an audit event.
- The store seeds an active owner-admin profile for `b.b.thodsawat@gmail.com`.
- `claimInitialOwnerAdmin()` has a special-case rule allowing the designated owner email through even when an active owner already exists.
- The reviewed `resolveVerifiedAdmin` implementation uses `isAdminEmail(verifiedEmail)`; the profile role written by `claimInitialOwnerAdmin()` is not itself used by that helper to authenticate a request.

### Impact and severity qualification

This is an unauthenticated privileged profile mutation and can create an audit event attributed to a caller-selected email. However, the current code review does **not** establish that this endpoint alone creates a Firebase identity or grants the caller a verified admin session. Therefore this finding is not described as a standalone account-takeover exploit. The direct confirmed risk is integrity/actor-attribution corruption and unauthorized mutation of the designated owner's in-memory profile. The separate F-17 bypass is the confirmed route that grants actual platform-admin API access.

### Required remediation

- Require a valid Firebase ID token and derive email exclusively from the verified token.
- Require the verified identity to match the pre-provisioned owner identity or a one-time out-of-band bootstrap authorization.
- Remove request-body email and hard-coded fallback identity.
- Make owner claim atomic and one-time in durable storage; log the verified Firebase UID as actor.
- Add tests for missing token, invalid token, caller-supplied designated email, non-designated email, and repeated/concurrent claim attempts.

**Blocking:** Yes for owner-bootstrap hardening before Production; the direct privilege-bypass blocker remains F-17.

## F-19 — Medium / Conditional: Admin bootstrap route has a fail-open condition when no owner is active

### Evidence

`GET /api/admin/bootstrap` denies only when both conditions are true:
- `admin.isAdmin` is false; and
- `hasActiveOwnerAdmin()` is true.

If the store has no active owner, an unauthenticated caller is allowed through and receives dashboard statistics, profiles, plans, payment slips, promo codes, post jobs, AI prompts, system settings, masked secrets, audit logs, and Founder Pass information.

The current source seeds an active owner-admin profile, so this specific anonymous branch is not the default seeded state. It remains a fail-open condition if owner state becomes absent (for example, through future seed/configuration changes or profile suspension/deletion behavior). With F-17, the demo header also bypasses the conditional gate regardless of owner state.

### Required remediation

Always require a verified admin for the full bootstrap endpoint. If first-owner setup needs bootstrap metadata, expose a separate minimal public status endpoint containing no user, payment, settings, audit, or secret data.

**Blocking:** Yes before enabling this bootstrap route in a production environment where owner state can be absent.

## Verification limitations

- This phase is static source review; no HTTP integration tests were executed.
- No Production endpoint was probed.
- No source code or runtime configuration was changed.
- The audit branch contains documentation only; all remediation remains outstanding.
