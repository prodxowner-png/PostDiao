# PostDiao — Supabase Unification & Firebase Cutover Plan

**Status:** Approved planning baseline; implementation not yet cut over  
**Prepared:** 2026-12-08  
**Repository baseline:** `audit/full-technical-audit-2026-12-07` at `6f5eea7fc42fdf8149620754345656065040a205`  
**Target Supabase project:** `PostDiao` / `gjimlcxwfblzpefnenks` / `ap-southeast-2`

## 1. Decision and target boundary

PostDiao will converge on **Supabase as its only application data platform**:

- **Vercel:** web application hosting, server-side API runtime, and scheduled invocations.
- **Supabase:** PostgreSQL, Auth, RLS, Storage, SQL functions, and durable job state.
- **Firebase:** legacy source only during the migration window; remove after reconciliation and a verified cutover.
- **No new infrastructure provider** is introduced by this plan.

The v3.1 specification names Inngest for durable workers and cron. To keep the runtime within the approved Vercel/Supabase boundary, the implementation plan substitutes a **PostgreSQL-backed job queue** (leases, attempts, retry schedule, idempotency, and dead-letter state) invoked by Vercel Cron. Do not implement a process-local queue. Validate the current Vercel Cron limits and deployment configuration before enabling schedules.

Do not combine the database/Auth migration with a Vite-to-Next.js framework replacement. Preserve the currently working Vite + React application while moving persistence and authorization behind stable server APIs. Revisit framework migration as a separate release after backend parity.

## 2. Verified baseline (read-only inspection)

### 2.1 Repository and runtime

- The existing application uses Vite + React + Express.
- `src/lib/firebase.ts` initializes Firebase Auth, Firestore, and App Check.
- `src/context/WorkspaceContext.tsx` still uses Firebase Auth/Firestore for workspace state and operations.
- `src/lib/auth/workspace-authorization.ts` on the audit branch still verifies Firebase ID tokens and reads Firestore membership.
- `src/lib/billing/server-store.ts` and `src/lib/admin/store.ts` contain process-local `Map` persistence. These are not safe for multi-instance or restart durability.
- `src/lib/security/workspace-provider-token-vault.ts` on the audit branch already stores encrypted provider tokens in Supabase using server-only credentials and AES-256-GCM AAD binding.
- Meta OAuth remains intentionally fail-closed until state is durably bound to a verified user and workspace.
- The existing Vercel Preview check previously returned HTTP 200 for `/`, but HTTP 404 for `/api/health` and `/api/ai/status`. This means the Express API is not proven to be deployed as Vercel functions. Do not treat the current frontend Preview as backend integration proof.

### 2.2 Existing parallel pull requests

The repository has separate, unmerged work streams:

- PR #11, `migration/v31-next-supabase-foundation`: Next.js foundation, Supabase server clients, Billing/Ads persistence, SQL migrations, and PostgreSQL tests.
- PR #14, `feat/supabase-auth-migration`: opt-in Supabase Auth preview and JWT verifier. It explicitly does not open Workspace or replace the Firebase-first production login.
- PR #15, `audit/full-technical-audit-2026-12-07`: security remediation and durable provider-token vault.

These branches were developed independently from `main`. Do not merge them blindly or assume their files are mutually compatible. Reconcile their code and migration history on a single integration branch after reviewing exact diffs and tests. Keep `main` and the current production deployment unchanged.

### 2.3 Supabase Development project

The linked project is `ACTIVE_HEALTHY`, PostgreSQL 17.12, region `ap-southeast-2`.

The remote migration history contains these eight versions:

- `20261206105026` — `0001_initial_schema`
- `20261206105051` — `0002_phase2_ads`
- `20261206113011` — `add_missing_foreign_key_indexes`
- `20261206113349` — `revoke_public_default_privileges`
- `20261206114025` — `revoke_public_function_execute`
- `20261206114448` — `revoke_storage_default_privileges`
- `20261206131924` — `billing_persistence_v31`
- `20261207041944` — `workspace_provider_token_vault`

Seventeen public tables were observed, all with RLS enabled:

| Domain | Tables |
|---|---|
| Tenant and publishing | `workspaces`, `workspace_members`, `social_accounts`, `posts`, `post_targets` |
| Ads and automation | `ad_accounts`, `ad_campaigns`, `ad_insights_snapshots`, `automation_rules`, `automation_rule_executions` |
| Audit and billing | `audit_logs`, `plans`, `workspace_subscriptions`, `payment_slips`, `founder_pass_meta` |
| Security | `oauth_states`, `workspace_provider_tokens` |

Observed row counts: six plan rows and one Founder Pass metadata row; zero rows in workspaces, workspace members, posts, payment slips, and audit logs. The `auth.users` count was zero at inspection time. These counts describe the Supabase project only; Firebase data has not yet been exported or counted.

### 2.4 Security posture observations

- RLS is enabled on all 17 observed public tables.
- The `anon` role has no table-level SELECT grants on these tables.
- The authenticated role has only selective table privileges; several sensitive tables remain server-only.
- `social_accounts` and `ad_accounts` are not directly selectable by authenticated clients. Their policies do not override missing table grants.
- `workspace_provider_tokens` has no client policies and is accessible to the server role only. The server vault uses encrypted token values; plaintext tokens must never enter database rows or logs.
- `oauth_states` is server-managed: service role has INSERT but no direct SELECT/UPDATE/DELETE grant; one-time consumption is implemented through a restricted `consume_oauth_state` function.
- `founder_pass_meta` has no client policy and is server-managed.
- `payment_slips` and `audit_logs` have workspace-member SELECT policies. Their write paths must remain constrained to trusted RPC/server flows; never add broad client write grants to make an integration work.
- Workspace membership and role checks are implemented through `private.is_workspace_member` and `private.has_workspace_role` policy helpers. Preserve their tenant-scoped semantics.
- Security-definer functions and their grants need continued review. Do not remove authorization checks or broaden EXECUTE grants to silence advisor warnings.

A separate verification pass is required for append-only audit triggers, storage bucket policies, column-level token revocations, and all function EXECUTE grants before any production release.

## 3. Target data model and identity strategy

### 3.1 Canonical identity

Supabase Auth UUIDs become the canonical user identifiers for all new application operations. Firebase UIDs are opaque strings and **must never be cast to UUIDs**.

Create a private, server-only identity mapping relation in a reviewed migration, conceptually:

- `firebase_uid TEXT UNIQUE NOT NULL`
- `supabase_user_id UUID UNIQUE NOT NULL REFERENCES auth.users(id)`
- migration status, proof method, timestamps, and audit metadata

Only trusted server code may create or update mappings. The client must not be able to claim an arbitrary Firebase UID or attach a Workspace to a different Supabase user.

For an existing account, require proof of control of the legacy Firebase identity and the destination Supabase identity (or a short-lived, one-time migration challenge created after both are verified). Do not trust email equality alone as proof of account ownership.

### 3.2 Password and provider migration

Do not assume Firebase password hashes can be imported directly or that password credentials are portable. Default to a verified account-linking / password-reset transition unless a tested, documented hash-import path is proven compatible.

Google OAuth and phone OTP require explicit Supabase Auth provider, SMS, CAPTCHA, and redirect configuration plus Preview tests. Keep Firebase login available until the replacement login has passed end-to-end account recovery, MFA/provider, session-refresh, and protected-route tests.

### 3.3 Workspace and domain mapping

Build an explicit mapping manifest for every Firestore collection/document path to a PostgreSQL table and key. Preserve source identifiers in dedicated legacy-ID columns or a private migration map; do not overload UUID primary keys with Firebase IDs.

Required relationship order:

1. Supabase Auth users and identity mappings.
2. Workspaces and owner memberships.
3. Additional workspace memberships and roles.
4. Social accounts and encrypted provider credentials.
5. Posts and post targets.
6. Ad accounts, campaigns, and insight snapshots.
7. Automation rules and execution/idempotency history.
8. Subscriptions, payment slips, and Founder Pass allocation.
9. Audit history and reconciliation metadata.

Every imported row must retain source identity, source timestamp where available, destination ID, and migration batch reference. Preserve status history and financial amounts exactly; use decimal/numeric values and never floating-point arithmetic for money.

### 3.4 Provider token compatibility

The current `workspace_provider_tokens.workspace_id` is TEXT to support legacy Firebase Workspace IDs and future UUIDs. This is a transition design, not the final relational model. Before changing it:

- inventory all provider-token rows and account identifiers;
- confirm whether the active application is still writing Firebase Workspace IDs;
- add a safe mapping to the canonical Supabase Workspace UUID;
- verify encryption AAD compatibility and re-encrypt only through a tested server-side process if the AAD changes;
- preserve provider, account ID, token kind, expiry, and actor metadata.

Never expose the vault table to browser roles.

## 4. Required application work

### 4.1 Auth and protected routes

- Reconcile PR #14's Supabase Auth preview with the server/browser clients from PR #11.
- Add a single auth abstraction and a protected Workspace boundary based on verified Supabase claims plus database membership.
- Replace Firebase token verification in server APIs only after Supabase JWT verification and membership authorization are wired and tested.
- Keep a migration-only dual-auth boundary. Do not accept either token interchangeably without explicit issuer, audience, subject, and identity mapping validation.
- Keep admin authorization separate from ordinary workspace roles; do not infer platform-admin status from editable user metadata.

### 4.2 Persistence

Replace process-local Admin, Billing, Subscription, Payment Slip, System Secret, and Audit stores with durable repositories. Every multi-row money operation must be a single database transaction/RPC with row locks, idempotency, audit insertion, and clear state transitions.

Payment approval/rejection must remain a privileged server/admin action. Present the slip details to the operator before approval/rejection; no automatic decision based solely on OCR or a third-party verification response.

### 4.3 API runtime on Vercel

First establish which existing Express endpoints can run as Vercel Functions or migrate them to the selected server API structure. The current Vite static deployment returning 404 for `/api/health` proves the backend routing is not ready. Add a Preview smoke test that checks:

- `/api/health` returns a real backend response;
- Supabase connectivity is verified server-side without exposing credentials;
- protected API requests reject missing, expired, wrong-audience, and cross-workspace tokens;
- service-role credentials are never bundled into browser assets.

Do not deploy or change Production aliases during this work.

### 4.4 Durable scheduled jobs without process memory

Implement a PostgreSQL job table with at minimum: job type, payload schema/version, workspace ID, idempotency key, scheduled time, state, attempt count, lease owner/expiry, next retry time, last safe error code, and created/updated timestamps.

Vercel Cron invokes a protected dispatcher. The dispatcher claims work atomically using row locks / `SKIP LOCKED`, leases jobs, and records every attempt. Workers must be idempotent and isolate each publishing target. Use bounded retries, exponential backoff, stale-lease recovery, and terminal/dead-letter states. Store no plaintext credentials in job payloads.

All scheduling uses `Asia/Bangkok` semantics at the application boundary while timestamps are stored in UTC. Confirm Vercel Cron plan limits and schedule configuration before enabling recurring jobs.

## 5. Financial and security invariants

The following v3.1 requirements remain release blockers:

- AES-256-GCM encryption for all external tokens; never log or return plaintext or ciphertext.
- Separate Meta Page Access Tokens for publishing from Meta User Access Tokens for Marketing API permissions.
- Column-level revocation for encrypted token columns, in addition to RLS.
- Server-side RBAC for every mutation, using the specified owner/manager/marketer role matrix.
- Post and per-target publishing idempotency; retries only for failed targets.
- Meta ad launch must create Campaign as PAUSED, then AdSet, Creative, Ad, and activate only after all steps succeed.
- Enforce minimum daily budget 50 THB and the account daily-spend cap atomically for Quick Boost and Auto-Boost.
- Enforce Auto-Boost unique execution locks and Stop-Loss minimum-spend gate (default 100 THB).
- Audit publish completion, retry, ad launch, pause/resume, Stop-Loss, and Auto-Boost with user/system actor and structured metadata. Auto-Boost logs must include the boosted post title/snippet.
- Audit history is append-only; no update/delete path for ordinary users or admins.
- Demo data and demo mode must be explicitly isolated from live reads/writes.

## 6. Migration phases and exit gates

| Phase | Work | Exit gate |
|---|---|---|
| 0. Baseline protection | Freeze current Production path; capture deployment/env names; verify backups and rollback owners | Production remains unchanged; restore procedure documented |
| 1. Schema reconciliation | Reconcile PR #11 migrations with remote migration history; inspect every table, FK, index, policy, grant, trigger, RPC, and Storage bucket | Clean migration history; repeatable local PostgreSQL test run; no unexpected schema drift |
| 2. Identity foundation | Implement private Firebase UID ↔ Supabase UUID mapping and secure account-linking flow | Tests prove no forged mapping, duplicate mapping, or cross-user linking |
| 3. Auth integration | Supabase login, callback, recovery, session refresh, route protection, API JWT validation | Auth and protected API tests pass; Firebase login remains fallback |
| 4. Persistence/API | Replace memory stores and Firebase reads/writes incrementally with Supabase repositories and Vercel API routes | Restart/multi-instance durability, transactional billing, tenant isolation pass |
| 5. Data rehearsal | Export Firestore read-only; transform into staging; dry-run import; compare counts, relationships, balances, statuses, and timestamps | Zero unexplained discrepancies; repeatable import and rollback rehearsal |
| 6. Jobs/integrations | Durable queue, Vercel Cron dispatcher, publishing adapters, Meta guardrails, retries, LINE idempotency | Duplicate/retry/partial-failure tests pass; no action on live ad accounts in tests |
| 7. Cutover rehearsal | Freeze writes briefly in a rehearsal environment, final delta export, import, reconcile, switch Preview | Sign-off on parity, monitoring, support and rollback |
| 8. Production cutover | Explicit approval, backup, controlled write freeze, final delta, auth/API switch, smoke tests | Business, security, and financial smoke tests pass; rollback window remains open |
| 9. Firebase retirement | Remove Firebase dependencies/config/rules only after all production traffic and data are verified on Supabase | No Firebase runtime references or active production dependency remains |

## 7. Required automated verification

- RLS matrix: anonymous, owner, manager, marketer, viewer, non-member, and cross-workspace user.
- Identity: legacy UID mapping cannot be forged, duplicated, or rebound.
- Billing: concurrent slip approvals, repeated approval, repeated rejection, Founder Pass last-seat race, quota exhaustion/reset, and transaction rollback.
- Audit: every sensitive mutation appends exactly one audit event; update/delete attempts fail.
- Tokens: AAD tampering, wrong workspace/account/provider, expiry, rotation, and secret redaction.
- Publishing: duplicate events, worker crash, lease expiry, partial platform failure, retry only failed targets.
- Ads: cap race, minimum budget, PAUSED-first sequence, activation failure, Auto-Boost duplicate lock, Stop-Loss min-spend gate.
- Runtime: Vercel Preview API smoke tests, no secret in client bundle, and no process-local persistence.
- UI: retain the v3.1 Quiet Luxury requirements and verify mobile 375px, tablet 768px, desktop 1440px.

## 8. Safety boundary for this plan

This document is a plan, not an execution script. During the current approved phase:

- No Firebase data has been exported or changed.
- No Supabase production schema, data, Auth provider, RLS, grants, or Storage settings have been changed.
- No Production environment variables, aliases, or deployments have been changed.
- No PR has been merged.
- No live Meta/LINE publishing or ad operation has been triggered.

Before any production DDL/DML, user migration, authentication cutover, Firebase deletion, or Production deployment, provide the exact change set, impact, tested rollback, and request a separate explicit confirmation.
