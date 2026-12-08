# PostDiao — Supabase Unification & Firebase Migration Plan

**Status:** Planning baseline (no production cutover authorized)  
**Prepared:** 2026-12-08  
**Target:** Supabase Auth + PostgreSQL + RLS + Storage, deployed on Vercel  
**Scope:** Replace Firebase as the application identity/data platform without losing existing users, workspaces, posts, connections, billing history, or audit evidence.

## 1. Executive decision

Supabase is the sole target platform for application Auth, relational data, private file storage, and durable workflow state. Vercel remains the application/API runtime and scheduler. Firebase is a legacy source during migration only and is not a target dependency.

The v3.1 blueprint names Inngest for durable workers. The PostDiao infrastructure constraint is Vercel, Supabase, or Firebase only, so this plan replaces Inngest with a **PostgreSQL-backed job queue in Supabase**, claimed by authenticated Vercel Cron-triggered server routes. The queue must provide leases, retry/backoff, idempotency, per-target isolation, and append-only audit events. Do not add another hosted queue provider.

Do not combine the data/Auth migration with a Vite-to-Next.js cutover. Keep the existing Vite + Express production route intact until a separately deployed target passes parity and security gates.

## 2. Verified baseline (2026-12-08)

### Application and GitHub

- Repository: `prodxowner-png/PostDiao`.
- Current application code on the audit line is Vite + React + Express; `package.json` runs Vite build and `server.ts` starts Express.
- `src/lib/firebase.ts` initializes Firebase Auth, Firestore, and App Check.
- `src/context/WorkspaceContext.tsx` imports Firebase Auth and Firestore APIs directly.
- `src/lib/auth/workspace-authorization.ts` verifies Firebase ID tokens and reads Firestore workspace ownership.
- `src/lib/billing/server-store.ts` and `src/lib/admin/store.ts` still contain process-local Map-backed state in the audited application line.
- `server.ts` exposes Express API routes; the earlier Vercel Preview check returned HTTP 404 for `/api/health` and `/api/ai/status`. Therefore the existing Express API has not been proven to run on the current Vercel Vite deployment.
- Existing migration/auth work is split across open PRs #11, #14, and #15. Reuse and reconcile their code; do not duplicate the Next.js foundation or Supabase Auth preview.

### Supabase Development project

- Project: `PostDiao`, ref `gjimlcxwfblzpefnenks`, region `ap-southeast-2`, PostgreSQL 17.12, status `ACTIVE_HEALTHY`.
- Applied migration history contains eight versions through `20261207041944_workspace_provider_token_vault`.
- Seventeen public tables were found: `workspaces`, `workspace_members`, `social_accounts`, `posts`, `post_targets`, `ad_campaigns`, `automation_rules`, `audit_logs`, `ad_accounts`, `ad_insights_snapshots`, `automation_rule_executions`, `plans`, `workspace_subscriptions`, `founder_pass_meta`, `payment_slips`, `oauth_states`, and `workspace_provider_tokens`.
- All seventeen tables have RLS enabled.
- Current counts: `auth.users=0`, `workspaces=0`, `workspace_members=0`, `posts=0`, `payment_slips=0`, `audit_logs=0`; `plans=6` and `founder_pass_meta=1`. This is a Development project snapshot, not proof that Firebase contains no user data.
- `workspace_provider_tokens` is server-only: no anon/authenticated table grants or policies; service_role has CRUD. The table stores encrypted tokens and uses workspace/provider/account/token-kind scoped AAD.
- `social_accounts` and `ad_accounts` have no authenticated table grants, protecting token-bearing records from direct browser reads.
- `oauth_states` has no client grants or policies; service_role has INSERT only and a SECURITY DEFINER one-time consume function is executable by service_role only.
- `audit_logs` has an authenticated member SELECT policy, no authenticated INSERT/UPDATE/DELETE grants, and database triggers blocking UPDATE, DELETE, and TRUNCATE.
- Billing mutations are implemented through narrowly scoped RPCs; `review_payment_slip` is service_role-only and performs approval/rejection and subscription/Founder Pass changes atomically.
- Existing RLS policies are not uniform: workspace membership and role helper functions are used. Preserve this design and test each role. Never weaken RLS or grants to make migration tests pass.

## 3. Target architecture

| Layer | Target |
|---|---|
| Web app and HTTP APIs | Next.js App Router on Vercel |
| Browser auth | Supabase Auth with publishable key and `@supabase/ssr` cookie session |
| Server auth | Verify Supabase session/claims on every protected route; derive user ID from verified claims, never from request body |
| Relational source of truth | Supabase PostgreSQL |
| Tenant authorization | `workspace_members` + role-aware RLS; server-side RBAC on every mutation |
| Files | Private Supabase Storage buckets for payment slips and any private material; public media only where explicitly intended |
| Provider credentials | Server-only encrypted token vault; no plaintext token in DB, logs, client bundle, or API response |
| Background work | Supabase PostgreSQL job queue with Vercel Cron worker invocations |
| Scheduled triggers | Vercel Cron for bounded polling; PostgreSQL stores schedule, lease, retry, and idempotency state |
| Audit | Append-only `audit_logs`, written by trusted server/RPC paths |

### Queue contract (replacement for Inngest)

Implement a queue table in a later additive migration, not as part of this planning commit. Minimum fields: job ID, workspace ID, job type, payload JSON, idempotency key UNIQUE, status, available_at, locked_until, locked_by, attempt_count, max_attempts, last_error_code, created_at, updated_at, completed_at. Claim work transactionally with `FOR UPDATE SKIP LOCKED`; use a bounded lease and heartbeat; retry transient errors with exponential backoff and jitter; move exhausted jobs to a terminal failed state. Keep one independently idempotent job per post target. Vercel Cron must call a server-only route protected by a rotated secret and strict request validation. A missed Cron tick must not lose scheduled work.

## 4. Identity and tenant migration model

### Stable identity mapping

Firebase UIDs are opaque strings and must **never** be cast to UUIDs. Add an explicit legacy mapping layer in a reviewed additive migration:

- `legacy_identity_map(firebase_uid text PRIMARY KEY, supabase_user_id uuid UNIQUE REFERENCES auth.users(id), migration_status, verified_at, migrated_at, created_at)`.
- `legacy_workspace_map(firebase_workspace_id text PRIMARY KEY, workspace_id uuid UNIQUE REFERENCES public.workspaces(id), migrated_at)`.
- Keep legacy identifiers as migration metadata only; do not use them as authorization credentials after cutover.
- Workspace memberships are recreated in `workspace_members` using the mapped Supabase UUID and an allowlisted role mapping. Unknown roles are quarantined for manual review, not silently promoted.

Mapping tables belong in a non-exposed schema (for example `private`) with RLS/privileges restricted to trusted migration/server code. They must not be exposed through the browser Data API.

### Auth migration

1. Inventory Firebase users and providers (email/password, Google, phone/MFA), verified status, disabled status, and linked identities without exporting password plaintext.
2. Do not assume Firebase password hashes can be imported safely or losslessly. Use a verified legacy-session exchange or a controlled password-reset/re-authentication flow; retain the old login until each user has a working Supabase identity.
3. Prove control of the Firebase account before creating the mapping. Enforce unique email/phone collision handling and preserve provider linkage; ambiguous collisions require manual resolution.
4. Create Supabase Auth users through trusted server-side Admin code only. Browser clients use publishable keys only.
5. Store roles in `workspace_members` (or trusted app metadata only where appropriate); never authorize from user-editable `user_metadata`.
6. Switch server APIs to Supabase identity only after membership mapping and RLS tests pass for every migrated workspace.
7. Retain Firebase read-only as a rollback source during the agreed observation window. Remove Firebase SDK/config/rules only after no production route or background task depends on it and rollback is formally closed.

## 5. Data mapping inventory

| Firebase/source domain | Supabase target | Migration requirements |
|---|---|---|
| Firebase Auth users | `auth.users` + `private.legacy_identity_map` | Verified identity mapping; no UID-to-UUID casts; re-auth/reset strategy |
| Firestore workspaces | `workspaces` + `legacy_workspace_map` | Preserve workspace identity/name/plan metadata; generate UUID and map old ID |
| Workspace members / roles | `workspace_members` | Map user and workspace IDs; validate role allowlist and owner invariants |
| Social accounts | `social_accounts` + `workspace_provider_tokens` | Separate metadata from credentials; re-authorize/refresh where tokens cannot be safely migrated; encrypt with AAD |
| Posts | `posts` | Preserve source IDs as migration metadata, content, media, schedule, status, idempotency |
| Per-platform publish targets | `post_targets` | Preserve platform status, provider post ID, error state, published timestamp; do not replay already-published targets |
| Ad accounts/campaigns | `ad_accounts`, `ad_campaigns`, `ad_insights_snapshots` | Preserve currency and minor-unit semantics, daily caps, external IDs, campaign state and snapshots |
| Automation rules/executions | `automation_rules`, `automation_rule_executions` | Validate rule schemas; preserve deduplication keys and execution history |
| Billing plans/subscriptions | `plans`, `workspace_subscriptions` | Reconcile plan code, entitlement, expiry, quota and Founder Pass seat totals |
| Payment slips | `payment_slips` + private `payment-slips` Storage bucket | Preserve original evidence, status, reviewer and timestamps; never auto-approve |
| Admin settings/secrets | Persistent admin tables / server secret store | No process-local Map; secrets re-entered/rotated where source encryption key provenance is unknown |
| Audit records | `audit_logs` | Preserve actor/action/time/metadata; append-only import path; do not rewrite old events |

The current Development counts above do not describe the Firebase source volume. Before any data movement, obtain source collection counts, document samples, storage object counts, and billing reconciliations from the actual Firebase project.

## 6. Migration phases and release gates

### Phase A — Reconcile existing implementation branches

- Review PR #11 (Next.js/Supabase data and billing foundation), PR #14 (isolated Supabase Auth preview), and PR #15 (security audit).
- Compare overlapping files and migrations; choose one canonical target branch and remove duplicate/conflicting migration histories only through reviewed Git changes.
- Keep production `main`, existing Firebase login, and current Vercel deployment unchanged.
- Confirm the correct Vercel project and Preview routing before expecting Next.js API routes to exist.

**Exit gate:** one clean migration branch; no duplicated SQL version, no conflicting lockfile, CI passes.

### Phase B — Close schema and security gaps

- Reconcile migration files with the actual Development migration history and schema; do not re-apply already-recorded migrations.
- Review FK indexes, constraints, column-level token access, Storage policies, function grants, `SECURITY DEFINER` search paths, and Data API exposure.
- Add legacy identity/workspace mapping tables and the durable queue only after schema review.
- Keep append-only audit triggers and deny-by-default internal tables.

**Exit gate:** migrations replay on an ephemeral PostgreSQL/Supabase-compatible database; RLS tests prove cross-workspace isolation for anon, viewer, marketer, manager, and owner; grants match each table's access model.

### Phase C — Persistent application repositories

- Replace process-local Admin, Billing, Subscription, Payment Slip, System Secret, and Audit Maps/arrays with server-side repositories.
- Use transactional RPCs for payment review, subscription entitlements, quota consumption, Founder Pass allocation, ad budget reservation, and audit insertion.
- Add idempotency and concurrency tests; verify state survives process restart and multiple Vercel instances.
- Keep financial approval/rejection manual and auditable.

**Exit gate:** no business-critical process-local persistence remains; financial totals reconcile; every mutation has actor/workspace authorization and audit evidence.

### Phase D — Auth and Workspace bridge

- Implement the verified Firebase-to-Supabase identity exchange and mappings.
- Move WorkspaceContext reads/writes behind typed repository/API boundaries, then replace Firestore operations with Supabase queries/RPCs.
- Convert server authorization from Firebase ID token + Firestore ownership to verified Supabase claims + database membership.
- Keep Firebase login as fallback until user-level migration coverage is complete.

**Exit gate:** all users/workspaces map deterministically; login recovery works; cross-tenant access tests pass; no protected API trusts caller-supplied workspace IDs.

### Phase E — Files, provider connections, and jobs

- Migrate media and payment evidence to appropriate Supabase Storage buckets with private/public policy decisions documented.
- Reconnect provider accounts where token migration cannot be verified. Preserve AES-256-GCM, AAD binding, server-only decryption, and token-kind separation.
- Replace Inngest references with the Supabase job queue + Vercel Cron worker model; preserve scheduling in Asia/Bangkok, per-target retry isolation, and deduplication.
- Keep Meta OAuth disabled until state is tied to verified Supabase user + workspace and consumed once from durable storage.

**Exit gate:** upload/download permissions, token rotation, OAuth one-time state, scheduled publishing, retries, and ads financial guardrails pass integration tests.

### Phase F — Shadow, cutover, and rollback

1. Take and verify a Firebase export and Supabase backup/snapshot; record checksums and source counts.
2. Run a dry-run import; reconcile users, workspaces, memberships, posts, targets, storage objects, subscriptions, payment amounts, and audit counts.
3. Run shadow reads and compare critical views without dual-writing financial or provider actions.
4. Freeze writes briefly for final delta import; verify counts and monetary totals.
5. Switch Vercel traffic and environment variables to the Supabase-backed app only after explicit production approval.
6. Observe errors, auth success, job lag, payment integrity, and cross-tenant denials.
7. Rollback by restoring the prior Vercel deployment and Firebase-backed environment; do not delete Firebase data during the observation window.

**Exit gate:** signed reconciliation report, smoke tests, monitoring, support plan, and an independently tested rollback.

## 7. Blocking findings to resolve before cutover

| Severity | Finding | Required action |
|---|---|---|
| Critical / Blocking | Existing Vite/Express code still depends on Firebase Auth + Firestore; Next.js/Supabase Auth is only an isolated preview in PR #14 | Complete identity and Workspace migration before switching protected routes |
| Critical / Blocking | Admin and billing process-local stores are not durable across instances/restarts | Move to transactional PostgreSQL repositories |
| High / Blocking | Vercel Preview previously returned 404 for Express API endpoints | Decide and verify the target Vercel runtime/routing; do not assume root Express server is deployed |
| High / Blocking | Existing Next.js and Auth changes are split across PR #11 and #14 | Reconcile and test one canonical branch |
| High | Inngest is named in v3.1 but is outside the approved infrastructure set | Replace with Supabase queue + Vercel Cron |
| High | Firebase UID and Firestore workspace IDs do not match Supabase UUID foreign keys | Add explicit private mapping tables |
| Medium | `payment_slips` member-read policy allows any workspace member to read slip rows | Confirm product privacy intent; if slips are owner/manager/admin-only, implement narrower policy and test without broadening grants |
| Medium | `audit_logs` is member-readable and immutable; confirm metadata redaction before importing historic records | Redact secrets/PII from metadata while preserving evidence and append-only semantics |

## 8. Safety boundaries

- This branch contains a plan only. No Supabase schema/data mutation, Firebase export, Auth provider change, Vercel environment change, production deployment, PR merge, or Firebase deletion is performed by this plan.
- Never copy secrets into Git, migration files, logs, or chat. Keep service/secret keys server-only.
- Never expose token-bearing tables to browser roles to work around Data API configuration.
- Never remove RLS, grants, audit triggers, or authentication checks to make a test pass.
- Before any production migration or cutover, provide exact impact, backup, and rollback steps and obtain a separate explicit confirmation.
