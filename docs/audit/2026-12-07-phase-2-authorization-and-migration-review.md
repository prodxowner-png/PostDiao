# PostDiao Technical Audit — Phase 2 Authorization & Migration Review
Date: 2026-12-07

## Scope

Reviewed the main Express route declarations and authorization helper, Firestore rules, current in-memory stores, and the selected Supabase migration implementation on `migration/v31-next-supabase-foundation` and Supabase Auth preview implementation on `feat/supabase-auth-migration`.

This is a static source review. No production service, database, secret, deployment configuration, or migration was changed. No local runtime tests were run by the auditor.

## Executive update

The unauthenticated API exposure is broader than the initial summary. Main has multiple state-changing routes that do not establish a verified Firebase identity or workspace membership before using global platform credentials or mutating billing state. This remains a **Production release blocker**.

The new Supabase migration branch has materially better database boundaries and CI coverage than the legacy migration currently on main. However, PR #11 is a separate Next.js foundation and PR #14 is an isolated Supabase Auth preview; neither currently replaces the Firebase-authenticated Vite application on main.

## Findings

### F-10 — Critical / Blocking: Sensitive Express routes lack caller authentication and tenant authorization

**Evidence on main**
- `server.ts:561-598`: `POST /api/connections/line` accepts a LINE channel token, verifies it with LINE, and stores it without a verified user/workspace.
- `server.ts:601-681`: `POST /api/posts/publish` accepts publishing payload and uses the shared token vault. For non-draft posts it checks only the in-memory subscription; it does not call `authenticateAiWorkspace`.
- `server.ts:709-822`: `POST /api/ads/quick-boost` checks plan/quota and caller-supplied budget values, then can call Meta using the global token vault; no verified caller or workspace membership is established.
- `server.ts:825-858`: `PATCH /api/ads/campaigns/:platformCampaignId/status` can use the global Meta token to change campaign status without authentication or account/workspace ownership validation.
- `server.ts:861-880`: `PATCH /api/ads/rules/:id` accepts updates without authentication; currently it returns the submitted rule rather than persisting it.
- `server.ts:883+`: `POST /api/ads/evaluate-workers` checks only an in-memory workspace subscription and accepts caller-supplied campaign/rule/account arrays.
- `server.ts:1104-1127`: `GET /api/billing/status` accepts arbitrary `workspaceId` and returns that workspace's subscription/payment-slip records without authentication.
- `server.ts:1151-1166`: `POST /api/billing/sync-workspace` accepts caller-supplied owner, plan, status, quotas, and expiry and writes them to the in-memory subscription store.
- `server.ts:1170-1195`: `POST /api/billing/promptpay-qr` is unauthenticated. This endpoint may be intentionally public for checkout, but needs abuse/rate controls.
- `server.ts:1222-1268`: `POST /api/billing/submit-slip` accepts caller-supplied owner/workspace/email and can create or auto-approve a payment record based on SlipOK without verifying the caller's workspace membership.
- `server.ts:546-553`: `GET /api/oauth/meta/synced` returns the latest connected-asset snapshot without authentication.

**Impact**
Anonymous callers can access tenant billing data and can invoke publishing/advertising operations against credentials held by the server. Billing mutations can be forged through client-supplied workspace and entitlement fields. This is a cross-tenant isolation and financial-integrity failure.

**Required remediation**
Create one server-side identity middleware that verifies Firebase ID tokens (until the planned migration is complete), derives the caller UID, and checks workspace membership/role from the authoritative database. Apply it to every private route. For payment submission, derive owner/workspace from verified membership; do not accept owner identity or entitlement status from request JSON. Keep checkout QR public only if required, with strict request validation and rate limiting. Remove client-accessible subscription sync; update entitlements only through trusted payment/admin workflows.

**Blocking:** Yes.

### F-11 — Critical / Blocking: Global credential vault allows cross-tenant credential reuse

**Evidence on main**
- `server.ts:116-118`: platform token vault, OAuth state store, and latest Meta assets are module-global Maps/state.
- `server.ts:480-517`: Meta tokens are stored under global keys such as `meta_user_latest` or platform account IDs, without workspace/user scope.
- `server.ts:760-763` and `835-837`: Quick Boost and campaign status handlers fall back to the global `meta_user_latest` token.
- `server.ts:546-553`: latest Meta assets are globally returned.

**Impact**
A request that knows/guesses a platform account or campaign identifier may operate using another tenant's connected credential. Data is also lost on process restart and inconsistent across serverless instances.

**Required remediation**
Persist encrypted provider credentials with workspace/user/provider/account identifiers, scopes, expiry, revocation status, and access policy. Always resolve a credential only after verifying membership in the owning workspace. Remove global fallback tokens.

**Blocking:** Yes.

### F-12 — High / Blocking: OAuth flow does not bind state to the initiating browser identity or tenant

**Evidence on main**
- `server.ts:405-433`: OAuth start writes random state to a process-local Map and sets an HttpOnly cookie.
- `server.ts:436-444`: callback checks only that state exists and has not expired. It does not compare the cookie value to query state or bind the state to a verified user/workspace.
- `server.ts:480+`: callback stores the resulting user/page/ad tokens in the global vault.

**Impact**
The flow is not reliably associated with the tenant/user that initiated the connection, can fail across server instances, and is vulnerable to OAuth account-linking/CSRF confusion.

**Required remediation**
Require an authenticated user and selected workspace before starting OAuth. Store a hashed one-time state durably with user/workspace, validate both cookie and callback state, atomically consume it, and attach every returned credential to that workspace.

**Blocking:** Yes.

### F-13 — Medium / Blocking for production: Public AI demo bypass can be used to consume paid API resources

**Evidence on main**
- `server.ts:173-185`: `authenticateAiWorkspace` accepts `x-demo-mode: 1` without a bearer token for two fixed demo workspace IDs.
- The AI generation routes use this helper and call the configured Gemini provider.
- The Express app installs JSON parsing but no rate-limit middleware was found in `server.ts`.

**Impact**
If the API is publicly reachable, anonymous clients can invoke demo AI generation and potentially incur provider costs or exhaust shared demo quota.

**Required remediation**
Disable demo bypass in production at server startup, not only in the UI. Require an explicit non-production environment flag, add per-IP and per-user rate limits, and add a production-mode regression test proving the header cannot bypass authentication.

**Blocking:** Yes for public production deployment.

### F-14 — Medium: Owner claim endpoint mutates admin profile without authenticating the caller

**Evidence on main**
- `server.ts:1289-1311`: `POST /api/admin/claim-owner` calls `resolveVerifiedAdmin` but never checks `admin.isAdmin`; it also falls back to a hard-coded owner email when no verified email is present.
- `src/lib/admin/store.ts:675-755`: `claimInitialOwnerAdmin` mutates the in-memory profile store and writes an audit event.
- `src/lib/admin/store.ts:145+`: the store already seeds an owner-admin profile.

**Impact**
An unauthenticated caller can invoke an admin-named mutation and overwrite the seeded profile display name/role fields in process memory. Separately, the resolveVerifiedAdmin demo-header bypass described in F-17 means protected admin routes are also not reliably restricted to verified allowlisted identities.

**Required remediation**
Require a verified identity and an explicit allowlisted owner email before invoking the claim function. Remove the request-body email fallback and fail closed when no authenticated email is present.

**Blocking:** No for current allowlist-based admin API authorization; must fix before production hardening.

### F-15 — Medium: Admin audit trail is volatile and can misattribute actors

**Evidence on main**
- `src/lib/admin/audit.ts`: audit events are stored in a process-local array, initialized with seed events, and truncated to the newest 250 entries.
- `logAdminAction` defaults missing actor identity to a fixed seeded admin ID/email.
- This store is separate from Firestore workspace `auditLogs`, whose rules deny update/delete.

**Impact**
Admin actions are not durable or append-only across restarts/instances, and missing actor context can be attributed to the seeded administrator. This is not an adequate platform-wide financial/security audit record.

**Required remediation**
Persist platform admin audit events to a dedicated database table with append-only triggers, actor UID from verified claims, and no default actor identity. Preserve redaction and prohibit update/delete/truncate.

**Blocking:** Yes for financial/admin production operations.

### F-16 — Medium: Public post-media bucket exposes uploaded media to unauthenticated reads

**Evidence on PR #11 migration branch**
- `supabase/migrations/20261206105026_0001_initial_schema.sql:253+` creates the `post-media` Storage bucket with `public=true`.
- Upload policy checks workspace membership for the UUID folder prefix.

**Impact**
The upload path is membership-checked, but public bucket configuration means anyone with an object URL may read the media. This may be intentional for media destined for public social posts; it must not be used for private drafts or sensitive customer media.

**Required remediation**
Confirm the product's media privacy requirement. Keep public storage only for content intended to be public; use a separate private bucket for drafts/private assets and short-lived signed URLs for access.

**Blocking:** Conditional on media privacy requirements.

### F-17 — Critical / P1 / Blocking: Demo header bypass grants platform-admin access without authentication

**Evidence on main (server.ts, resolveVerifiedAdmin)**
- If an Authorization: Bearer header is absent, the helper checks only whether x-demo-mode equals 1.
- When that header is present, it returns isAdmin=true, email=demo-owner@postdiao.app, and isDemoAdmin=true without verifying a Firebase ID token or checking a production environment flag.
- Admin handlers such as POST /api/admin/secrets/:id/reveal call this helper and then gate access using only admin.isAdmin. The reveal handler does not independently reject isDemoAdmin.
- The same helper is shared by admin CRUD, settings, secrets, audit-log, and other privileged route handlers; each route must be checked for an additional demo-only data boundary rather than assuming the helper enforces one.

**Impact**
An unauthenticated caller able to reach the API can set x-demo-mode: 1 and pass the platform-admin authorization gate. At minimum, the secret-reveal endpoint is exposed to this bypass; other admin mutations/read endpoints using only admin.isAdmin are also at risk. This is materially more severe than the AI-only demo bypass described in F-13. The comment saying demo mode is intended only for payment preview does not enforce that restriction.

**Required remediation**
Remove demo-mode authorization from the shared resolveVerifiedAdmin helper. If demo payment preview is required, create a separate narrowly scoped handler that can access only synthetic demo records and cannot reveal secrets, mutate platform settings, manage users/plans/promos, or access real payment slips. Enforce the demo path only when NODE_ENV is not production and an explicit server-side feature flag is enabled. Add integration tests proving that missing/invalid bearer tokens plus x-demo-mode: 1 return 401/403 for every privileged admin route, especially secret reveal and payment review.

**Blocking:** Yes. Treat this as a Production security blocker until fixed and regression-tested.

## Supabase migration branch review

### Positive controls observed on `migration/v31-next-supabase-foundation`

- Initial schema uses a separate `private` schema and SECURITY DEFINER membership helpers with `SET search_path = ''`.
- RLS is enabled on core workspace tables and membership role checks constrain manager/member operations.
- Social account encrypted token columns are excluded from authenticated column-level SELECT grants.
- Billing functions use SECURITY DEFINER with empty search_path and explicitly revoke PUBLIC/anon/authenticated execution before granting only the intended role.
- Payment slip submission checks owner/manager membership, verifies uploaded storage object ownership, and reads amount from the canonical plan row.
- Payment review is service_role-only and locks the slip row; subscription/Founder Pass updates and audit insert occur in one transaction.
- OAuth state is stored hashed and consumed once by a service-role-only RPC.
- Ad budget reservation is service_role-only, locks the ad-account row, derives cap from the database, checks actor membership/role, and records append-only audit events.
- Billing test SQL includes RLS/grant, duplicate reference, file ownership, review idempotency, append-only audit, OAuth one-time state, and ad-budget cap checks.

### Remaining migration risks / work

- PR #11 is a new Next.js foundation while main remains Vite/Express/Firebase. It is not a drop-in Auth patch.
- PR #11's `get_or_create_workspace_subscription` permits any workspace member to read/create a trial subscription; confirm this matches member-role policy.
- `increment_workspace_ai_quota` checks workspace membership but not a specific editor role; confirm whether Viewer members should be allowed to consume AI quota.
- The public `post-media` bucket needs the privacy decision in F-16.
- The legacy `20261129000001_postdiao_owner_admin.sql` on main contains a SECURITY DEFINER initial-owner claim function that should not be applied as-is. PR #11 moves legacy migrations under documentation and adds a different schema/migration set; ensure deployment tooling never applies the legacy reference files.
- Hosted Supabase configuration, live RLS, Auth providers, storage policies, secret values, and production schema were not inspected.

## PR status and CI evidence (observed 2026-12-07)

- **PR #11**: GitHub check runs reported success for the combined Auth/security, PostgreSQL migrations, Vite, and Next.js validation job. The Supabase Preview job was skipped. The PR status endpoint itself had no commit statuses (total_count 0); check runs are the relevant CI evidence.
- **PR #14**: Auth/security/typecheck/build check runs reported success. Vercel branch preview deployment statuses also reported success. These are branch preview results, not proof of Production deployment.
- **PR #14 implementation**: `src/App.tsx` still wraps the primary application in the existing Firebase `WorkspaceProvider`. Supabase is exposed only through the opt-in `/auth/supabase-preview` route when `VITE_SUPABASE_AUTH_PREVIEW_ENABLED=true`. The new `ProtectedRoute` component is not wired around the primary app. Therefore PR #14 is an Auth preview, not completion of the Auth migration.

## Current authorization matrix (main)

| Route group | Authentication observed | Workspace authorization observed | Result |
|---|---|---|---|
| AI generation | Firebase token + Firestore owner read; demo header bypass | Owner check except demo | Partial; demo abuse risk |
| Meta OAuth start/callback | No verified user binding | None | Blocked |
| Meta synced assets | None | None | Blocked |
| LINE connect | None | None | Blocked |
| Publishing | None | Subscription-only check for non-drafts | Blocked |
| Quick Boost | None | In-memory subscription only | Blocked |
| Campaign status/rules | None | None | Blocked |
| Worker evaluator | None | In-memory subscription only | Blocked |
| Billing status/sync/slip | None | Request-supplied workspace/owner | Blocked |
| Admin CRUD/secrets/audit | Firebase token + verified allowlist OR unauthenticated x-demo-mode: 1 bypass | No tenant scope; platform admin gate is bypassable in demo mode | Critical: demo bypass exposes admin operations |

## Recommended order

1. Immediately remove the x-demo-mode bypass from resolveVerifiedAdmin on any publicly reachable deployment; isolate demo admin behavior behind a non-production-only route and environment guard. Add negative tests for every admin route.
2. Fix all private Express API routes with verified Firebase identity and workspace membership/role checks.
3. Remove global credential fallback and move OAuth/token persistence to workspace-scoped storage.
4. Remove client-controlled subscription sync and make payment-slip submission identity-derived.
5. Disable AI demo auth bypass in production and add rate limiting.
6. Replace in-memory platform admin audit store with append-only durable database audit.
7. Decide and document media bucket privacy.
8. Reconcile PR #11 and #14 into one migration plan; do not merge either independently as a completed Auth migration.
9. Run hosted Staging E2E after isolated CI and migration checks pass.

## Safety statement

This phase added review documentation only. No application source, migration, secret, database, Vercel deployment, or Production environment was changed.
