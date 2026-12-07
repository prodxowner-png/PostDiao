# PostDiao Full Technical Audit — 2026-12-07

> Audit status: Phase 1 static review of the main runtime, critical API routes, billing/admin stores, Firestore rules, legacy Supabase migration, CI, and selected open-PR implementation files. This is not yet an exhaustive line-by-line review of every UI, platform adapter, and worker module; those and runtime/hosted-environment checks remain follow-up work.

## Scope and method

- Repository: `prodxowner-png/PostDiao`
- Audited base: `main` at `6b522340719c89abbf55d08c7bcb495216781b84`
- Audit branch: `audit/full-technical-audit-2026-12-07` (created from the audited base)
- Read source files: `server.ts`, billing/admin stores, security helpers, Firebase Firestore rules, Supabase legacy migration, package manifest, CI workflow, and open PR file lists plus selected Supabase/Auth branch implementations.
- No Production deployment, database, migration, secrets, or existing branch was changed.
- Runtime build/tests were not executed in this audit session; findings below are static code review unless stated otherwise.

## Executive result

**NOT READY for Production.** Main has multiple unauthenticated API routes that can perform publishing, ad operations, billing mutations, and account-token storage. The current server stores platform tokens, OAuth state, billing state, and idempotency state in process-local Maps, which are not tenant-isolated or durable. The Supabase migration work is split across open PRs and is not part of main.

## Findings

### F-01 — Critical: Core publishing and ad APIs do not authenticate the caller

**Evidence**
- `server.ts:561-598`: `POST /api/connections/line` accepts a LINE access token and stores it without verifying a user or workspace.
- `server.ts:601-681`: `POST /api/posts/publish` validates payload and checks an in-memory subscription for non-draft posts, but does not call `authenticateAiWorkspace` or another identity/ownership check.
- `server.ts:709-822`: `POST /api/ads/quick-boost` checks plan quota and request fields but does not authenticate the caller or prove ownership of the ad account/page/post.
- `server.ts:825-880`: campaign status and automation-rule endpoints have no authentication/ownership check.
- `server.ts:883+`: worker evaluator relies on caller-supplied workspace data and a local subscription check; no verified caller identity is established at the route.

**Impact**
Unauthenticated callers can invoke sensitive operations; request-supplied workspace/account IDs are not authorization. Depending on stored tokens, this can result in unauthorized publishing or ad changes.

**Required remediation**
Add shared server-side Firebase/Supabase identity verification and workspace membership/role authorization to every non-public route. Derive user/workspace ownership from verified claims and database membership; never accept owner identity from request JSON. Add negative tests for missing token, invalid token, cross-workspace IDOR, and insufficient role.

**Blocking:** Yes.

### F-02 — Critical: Platform OAuth tokens and connected-asset snapshots are global process memory

**Evidence**
- `server.ts:116-118`: module-global `encryptedTokenVault`, `oauthStateStore`, and `latestMetaSyncedAssets`.
- `server.ts:480-517`: Meta user/page/ad tokens are stored by platform account ID or the single key `meta_user_latest`, with no workspace/user namespace.
- `server.ts:546-553`: `GET /api/oauth/meta/synced` returns the global latest connected-asset snapshot without authentication.
- `server.ts:561-573`: LINE tokens are also stored in the same global vault by LINE user ID.
- `server.ts:760-763` and `835-837`: ad operations fall back to the global `meta_user_latest` token.

**Impact**
One tenant's token can be selected by another tenant's API request. The latest asset snapshot can disclose account metadata to any caller. Process restarts/serverless instance changes also lose tokens and in-flight OAuth state.

**Required remediation**
Persist encrypted credentials with explicit `workspace_id`, `user_id`, provider, account ID, scopes, expiry, and revocation metadata. Retrieve only after verified workspace membership. Make OAuth state durable, one-time, expiring, and bound to the initiating user/workspace. Remove global token fallbacks and protect the synced-assets endpoint.

**Blocking:** Yes.

### F-03 — Critical: Billing status and subscription sync trust caller-controlled workspace/subscription fields

**Evidence**
- `server.ts:1104-1127`: `GET /api/billing/status` accepts arbitrary `workspaceId` and returns that workspace's subscription and payment-slip records with no authentication.
- `server.ts:1151-1158`: `POST /api/billing/sync-workspace` accepts client-supplied owner, plan, status, quotas, and expiry, then writes directly through `syncWorkspaceSubscription`.
- `src/lib/billing/server-store.ts:25-26`: subscriptions and slips are process-local Maps.
- `src/lib/billing/server-store.ts:131-134`: `syncWorkspaceSubscription` directly overwrites the record by workspace ID.
- `server.ts:1222-1268`: `POST /api/billing/submit-slip` accepts caller-provided ownerId/workspaceId and submitterEmail without authenticating ownership.

**Impact**
A caller can forge subscription state/quotas or inspect another workspace's slips. Billing and entitlement data are not durable across process restarts and can diverge across server instances.

**Required remediation**
Move subscription and slip state to durable Postgres transactions/RPCs. Verify user and workspace membership server-side. Only trusted payment review/verification paths may update plan/status/quotas. The client may request a slip submission, not declare an approved entitlement.

**Blocking:** Yes.

### F-04 — High: Admin bootstrap path can self-promote the first authenticated caller

**Evidence**
- `supabase/migrations/20261129000001_postdiao_owner_admin.sql:264-304`: `claim_initial_owner_admin()` is `SECURITY DEFINER`, checks only that `auth.uid()` is non-null, and allows the caller to become `owner_admin` whenever no active owner exists. The function contains no explicit `REVOKE EXECUTE FROM PUBLIC/anon` or narrowly scoped grant in this migration.
- The same function only blocks later claimants when an owner exists and the email is not a hard-coded designated email.

**Impact**
If this legacy migration is applied with default function execute privileges, the first authenticated user can claim Owner Admin. A SECURITY DEFINER bootstrap function is a privileged entry point and must not be publicly callable without a secure, one-time bootstrap authorization.

**Required remediation**
Do not apply this legacy migration as-is. Replace bootstrap with a one-time out-of-band secret/controlled operator flow or a pre-provisioned identity, serialize the claim transaction, explicitly revoke PUBLIC/anon execution, grant only the intended role, and test concurrent first-claim attempts.

**Blocking:** Yes.

### F-05 — High: OAuth state is not persisted or bound to a user/workspace

**Evidence**
- `server.ts:405-433`: OAuth start stores state in a process-local Map and sets a cookie.
- `server.ts:436-444`: callback checks only that state exists in the Map and is not expired; it does not compare the state cookie or bind state to an authenticated user/workspace.
- `server.ts:116-117`: state store is process-local.

**Impact**
OAuth may fail when callback lands on another instance and cannot reliably associate the connected Meta assets with the initiating tenant. The callback is not tied to an authenticated account context.

**Required remediation**
Use a persistent one-time state record (hash state at rest), bind it to authenticated user/workspace, validate the cookie/state pair, enforce short expiry, and atomically consume the state.

**Blocking:** Yes.

### F-06 — High: Legacy Supabase profile self-update policy appears recursively dependent on the same RLS table

**Evidence**
- `supabase/migrations/20261129000001_postdiao_owner_admin.sql:423-434`: `profiles_self_safe_update` uses subqueries against `public.profiles` from the policy on `public.profiles` itself to compare role/status/plan/quota fields.

**Impact**
The policy may recurse through RLS evaluation and fail with infinite-recursion errors; it also makes the authorization boundary difficult to reason about.

**Required remediation**
Use column-level grants and a narrowly scoped SECURITY INVOKER/DEFINER helper with a fixed safe search_path, or an explicit immutable-claims design. Validate on an isolated Supabase-compatible PostgreSQL instance with RLS enabled. Do not weaken RLS to bypass the error.

**Blocking:** Yes for this legacy migration.

### F-07 — High: Main branch is still Firebase/Vite/Express; Supabase/Next migration is only in open PRs

**Evidence**
- Main `package.json` contains Firebase, Express, Vite, and React; it does not declare `next`, `@supabase/ssr`, or `@supabase/supabase-js`.
- Main has no `src/app` Next.js app tree in the audited root listing.
- PR #11 adds Next.js/Supabase foundation, migrations, server routes, migration tests, and a Next.js CI build.
- PR #14 adds a Supabase Auth preview/client context and ProtectedRoute, but is separate from PR #11.

**Impact**
There is no single active identity/data architecture on main. Treating the Supabase work as deployed or production-ready would be inaccurate. The two PRs require a coordinated architecture decision and integration review before merge.

**Required remediation**
Choose a single migration plan and sequence. Keep Firebase as the current production identity until the replacement has server-side session verification, workspace membership mapping, RLS, data migration, rollback, and end-to-end tests. Do not merge parallel auth implementations independently.

**Blocking:** Yes for the migration release.

### F-08 — Medium: Main CI does not validate Supabase migrations or Next.js build

**Evidence**
- `.github/workflows/ci.yml` on main runs Bun install, auth tests, security tests, TypeScript check, and Vite build.
- PR #11 adds ephemeral PostgreSQL migration tests, billing/RLS/grant/atomicity tests, Next.js typecheck, and Next.js production build.

**Impact**
The current main CI cannot catch SQL migration failures, RLS/grant regressions, or Next.js build failures introduced by the migration branch.

**Required remediation**
Adopt the isolated PostgreSQL migration test job and Next.js checks only after the migration architecture is selected. Keep these tests isolated from Production and require them before merge.

**Blocking:** No for current Firebase-only runtime; yes for the Next/Supabase migration.

### F-09 — Medium: Demo fallbacks and in-memory idempotency are unsuitable as production persistence

**Evidence**
- `src/lib/billing/server-store.ts:25-26` uses Maps for subscriptions/slips and seeds demo workspaces/slips.
- `src/lib/audit/workflow-integrity.ts:463-464, 594` uses process-local Maps for completed/in-flight ad launch idempotency.
- `server.ts:182-185` accepts fixed demo workspace IDs with `x-demo-mode: 1` for AI auth bypass.

**Impact**
State is not shared across instances, can be lost on restart, and demo data/behavior can be confused with real tenant data if production environment flags or routes are misconfigured.

**Required remediation**
Move quota, billing, audit, OAuth state, and idempotency to durable tenant-scoped storage. Disable demo bypass in production by construction (not only UI hiding), and add production-mode tests asserting demo headers cannot bypass auth.

**Blocking:** Yes for production scale/reliability.

## Positive controls observed

- Firestore rules start with a global deny-all rule and use workspace owner checks for many workspace collections.
- AI generation routes perform Firebase ID-token lookup and verify the workspace owner before generating content.
- Admin API routes generally call `resolveVerifiedAdmin` and most write/reveal actions check `admin.isAdmin`.
- The legacy Supabase migration enables RLS on its nine listed tables and defines owner-admin restrictions plus select/insert-only audit policies.
- PR #11 adds additive billing persistence, private payment-slip storage, OAuth-state handling, ad-budget reservation, migration tests, and CI coverage; these still require code review and validation on the PR head before merge.
- PR #14's Supabase JWT verifier restricts algorithms to asymmetric signatures and validates tokens using the project's JWKS; its UI ProtectedRoute is a client-side UX gate, not a replacement for server authorization.

## Validation not yet performed

- No local install, `bun run lint`, `bun run build`, auth/security tests, PostgreSQL migration tests, Supabase advisors, or browser E2E tests were run.
- No live Supabase schema, RLS policies, grants, storage buckets, Auth providers, Vercel environment variables, or deployment state were inspected.
- No Production database or deployment was accessed or modified.

## Recommended remediation order

1. Close the unauthenticated route and cross-tenant token-isolation findings (F-01/F-02).
2. Close billing entitlement and data-leak findings (F-03).
3. Replace the unsafe legacy owner bootstrap and review all SECURITY DEFINER grants/search_path (F-04/F-06).
4. Make OAuth state and billing/quota/idempotency persistence durable and tenant-scoped (F-05/F-09).
5. Reconcile PR #11 and #14 into one explicit migration plan; audit the complete PR diffs and run the added isolated CI suite (F-07/F-08).
6. Perform Staging E2E and production-readiness checks only after the above pass.

## Branch safety

This report is committed only to `audit/full-technical-audit-2026-12-07`. No changes are proposed to `main`, Production, or any database by this audit.
