# PostDiao — Supabase Single-Platform Migration & Cutover Plan

**Status:** Planning / read-only assessment  
**Prepared:** 2026-12-08  
**Working branch:** `migration/supabase-cutover-plan`  
**Assessment baseline:** `audit/full-technical-audit-2026-12-07` at `6f5eea7fc42fdf8149620754345656065040a205`  
**Target platform:** Vercel + Supabase only. Firebase is a legacy source during migration, not a target runtime.

## 1. Executive decision

Supabase PostgreSQL + Supabase Auth + Supabase Storage is the target system of record for PostDiao. Vercel hosts the web application, server-side API routes/functions, and scheduled invocations. Do not introduce another hosting, database, queue, or authentication provider.

The migration must be incremental. Keep the current Firebase-backed production path available until the Supabase path has feature parity, verified identity/workspace mapping, tested RLS, reconciled data, and an approved rollback procedure.

This document records the current state and implementation sequence. It does not authorize production cutover, Firebase deletion, destructive DDL, or bulk data writes.

## 2. Verified current state

### 2.1 Supabase project inspected

The connected Supabase project is **PostDiao**, ref `gjimlcxwfblzpefnenks`, region `ap-southeast-2`, status `ACTIVE_HEALTHY`, PostgreSQL 17.12.

The migration history contains eight versions:

- `20261206105026` — `0001_initial_schema`
- `20261206105051` — `0002_phase2_ads`
- `20261206113011` — `add_missing_foreign_key_indexes`
- `20261206113349` — `revoke_public_default_privileges`
- `20261206114025` — `revoke_public_function_execute`
- `20261206114448` — `revoke_storage_default_privileges`
- `20261206131924` — `billing_persistence_v31`
- `20261207041944` — `workspace_provider_token_vault`

The public schema contains 17 application tables. RLS is enabled on all 17:

`workspaces`, `workspace_members`, `social_accounts`, `posts`, `post_targets`, `ad_campaigns`, `automation_rules`, `audit_logs`, `ad_accounts`, `ad_insights_snapshots`, `automation_rule_executions`, `plans`, `workspace_subscriptions`, `founder_pass_meta`, `payment_slips`, `oauth_states`, and `workspace_provider_tokens`.

Read-only row-count checks returned:

- `auth.users`: 0
- `workspaces`: 0
- `workspace_members`: 0
- `posts`: 0
- `payment_slips`: 0
- `audit_logs`: 0
- `plans`: 6
- `founder_pass_meta`: 1

These results show that the inspected Supabase project has schema and plan metadata, but no migrated users, workspaces, or business records. They do not establish the contents of Firebase.

### 2.2 Existing database access controls

Observed access model:

- `anon` has no SELECT access to the inspected public tables.
- `workspace_provider_tokens` has RLS enabled, zero policies, no anon/authenticated table access, and service-role CRUD access. This is intentionally server-only.
- `oauth_states` has RLS enabled, zero policies, and service-role INSERT only among the inspected table privileges. State consumption is through a restricted database function.
- `founder_pass_meta` has RLS enabled, zero policies, and service-role SELECT only among the inspected table privileges.
- `payment_slips` and `audit_logs` currently have workspace-member SELECT policies. Authenticated users have SELECT but no direct table INSERT/UPDATE/DELETE grants on these tables.
- `social_accounts` and `ad_accounts` have member SELECT policies, but authenticated users currently have no direct table SELECT grant; server-side access is required.
- Workspace, membership, posts, automation and subscription policies use `private.is_workspace_member` and/or `private.has_workspace_role` checks.
- Authenticated-callable `SECURITY DEFINER` functions were observed for subscription creation, quota increment and payment-slip submission. Their bodies include membership/role checks. Keep those checks and review function grants/search paths as part of the security test suite.
- Payment review and OAuth-state consumption functions explicitly require the service role.

**Important:** RLS being enabled is not by itself proof of tenant isolation. The policy predicates, table grants, RPC grants, storage policies, triggers and actual JWT role behavior must all be tested together.

### 2.3 Application repository

On the audit branch, the app remains Vite + React + Express. `src/lib/firebase.ts` initializes Firebase Auth, Firestore and App Check. `src/context/WorkspaceContext.tsx` and existing login/workspace flows still depend on Firebase. `server.ts` still verifies Firebase ID tokens and reads workspace records from Firestore for authorization and related operations.

The following in-memory persistence remains a migration blocker:

- `src/lib/billing/server-store.ts`: subscriptions, payment slips and related counters use process-local stores.
- `src/lib/admin/store.ts`: admin profiles, plans, promo codes, jobs, prompts, settings and secrets include process-local Maps.
- `src/lib/admin/audit.ts`: audit entries are process-local.

The audit branch already contains the encrypted Supabase provider-token vault. Its server-only secret-key access and AES-256-GCM additional authenticated data binding must be preserved.

### 2.4 Existing migration work must be reconciled, not duplicated

Two separate open migration PRs were inspected:

- PR #11, `migration/v31-next-supabase-foundation`: Next.js App Router, Supabase clients, billing/ad persistence APIs, SQL migrations and PostgreSQL tests.
- PR #14, `feat/supabase-auth-migration`: isolated Supabase Auth preview, browser auth client, claims-based auth context, JWT verifier and tests.

Neither PR establishes production cutover. PR #14 explicitly keeps default login, Workspace and existing APIs Firebase-first; it does not yet provide a trusted Firebase UID ↔ Supabase UUID mapping or wire Supabase JWT authorization into existing protected APIs.

The audit branch also contains work not necessarily present in those PRs. Before combining code, compare their base/head commits and resolve migration history, package manager/lockfile, environment variable names, encryption-key contract and deployment assumptions. Do not blindly merge parallel branches.

## 3. Target architecture

| Layer | Target responsibility |
|---|---|
| Vercel | Web frontend, server-side API/Route Handlers, scheduled invocations, preview deployments |
| Supabase Auth | User identity, sessions, JWT claims and account recovery |
| Supabase PostgreSQL | Workspace data, membership/RBAC, posts, social/ad metadata, billing, payment state, admin records, audit trail and durable job queue |
| Supabase Storage | Private payment receipts and application media with workspace-scoped policies |
| Supabase SQL/RPC | Atomic quota, payment review, idempotency, job claiming and other narrowly scoped transactions |

Do not add Inngest as a separate dependency/service. The existing publishing abstraction references Inngest concepts, but the project constraint is Vercel/Supabase/Firebase only. Implement durable work using PostgreSQL job tables with lease/claim semantics and Vercel Cron invoking authenticated server endpoints. A worker must be idempotent, retryable, observable, and safe across concurrent invocations.

Avoid combining a full Vite-to-Next.js framework replacement with the identity/data migration in one cutover. First establish one production path and parity plan; framework migration can be reviewed as a separate release boundary.

## 4. Identity and data model migration

### 4.1 Identity mapping

Do not cast Firebase UIDs to UUIDs. Introduce a private, server-managed mapping relation between the legacy Firebase UID (text) and the Supabase Auth user UUID. Required properties:

- unique Firebase UID and unique Supabase user UUID
- mapping provenance/status and timestamps
- no client read/write access
- only trusted server/admin migration operations can create or update mappings
- no authorization based on user-editable `user_metadata`

Every migrated workspace member must resolve to a valid `auth.users.id` and a corresponding membership row. Preserve the original Firebase UID as a migration reference for reconciliation and support, not as the new authorization principal.

### 4.2 Authentication transition

- Inventory Firebase sign-in providers, verified email/phone state, MFA, disabled/deleted accounts and recovery flows.
- Export identity metadata only through an authorized, secure process. Never export passwords into application logs or ordinary files.
- Do not assume Firebase password hashes are directly importable into Supabase Auth. Confirm supported hash parameters and test with representative accounts; otherwise use a verified password-reset/re-enrollment flow.
- Configure Supabase Auth providers, redirect allowlists, email/SMS provider, CAPTCHA and rate limits in the Development/Preview environment first.
- Verify Supabase JWT signatures, issuer, audience, expiry, subject UUID and role server-side. Never trust a browser-supplied user ID or workspace ID alone.
- Keep legacy login available until the new login, recovery, provider linking and session revocation paths pass acceptance tests.

### 4.3 Data mapping inventory

| Firebase domain | Supabase destination | Required treatment |
|---|---|---|
| Users | `auth.users` + private identity mapping | UUID mapping, provider and verification reconciliation |
| Workspaces | `workspaces` | preserve legacy ID mapping, owner and timestamps |
| Workspace members | `workspace_members` | map every member to Auth UUID; normalize roles and invite state |
| Social connections | `social_accounts` + provider token vault | separate metadata from encrypted credentials; never expose plaintext tokens |
| Posts and targets | `posts`, `post_targets` | preserve statuses, schedule timezone, media references and per-platform result |
| Ad accounts/campaigns | `ad_accounts`, `ad_campaigns`, `ad_insights_snapshots` | reconcile external IDs, currencies, budgets and paused/active state |
| Automation | `automation_rules`, `automation_rule_executions` | preserve rule configuration, idempotency and execution history |
| Billing | `plans`, `workspace_subscriptions`, `payment_slips`, `founder_pass_meta` | reconcile entitlement dates, amount, status, reviewer and Founder Pass count |
| Admin | existing schema plus reviewed additions | persistent CRUD; strict platform-admin authorization |
| Audit | `audit_logs` | append-only, actor and timestamp provenance; never overwrite historical entries |
| Files | private Supabase Storage buckets | copy objects, verify checksums/size/MIME and update references |

The table is an initial mapping. It is not proof that all Firestore collections, nested documents, subcollections or fields have been inventoried.

## 5. Security and correctness gates

No cutover until all gates pass:

1. **Tenant isolation:** owner, manager, marketer and viewer can access only their allowed workspace data; cross-workspace reads and writes fail.
2. **Privilege boundaries:** anonymous users have no access; service/secret keys exist only in server runtime; sensitive tables and RPCs have minimum grants.
3. **Payment integrity:** submission, approval/rejection, subscription entitlement and Founder Pass allocation are transactional, idempotent and auditable. Payment approval/rejection remains an explicit authorized admin action.
4. **Append-only audit:** authenticated and service application paths cannot update/delete audit history; verify triggers and privileges, and record denied attempts where appropriate.
5. **Token protection:** provider tokens are encrypted at rest, AAD-bound to workspace/provider/account/token-kind, never returned to browsers, and never logged.
6. **Storage privacy:** receipt/media buckets remain private; policies bind object paths to workspace membership and upload ownership; signed URLs are short-lived.
7. **Durable jobs:** concurrent claims cannot duplicate publishing; retries have bounded backoff; schedule uses `Asia/Bangkok`; every state transition is audited.
8. **Operational recovery:** restore a database backup and storage backup in a non-production environment; prove rollback before cutover.

### Known policy review item

The current `payment_slips_read_member` and `audit_logs_select_member` policies allow all workspace members to SELECT rows. Review whether payment receipts/transfer references and audit metadata should be restricted to owner/manager or a dedicated finance/admin capability. Do not weaken RLS or grants to make the client work; implement the intended role boundary and test it.

Also inspect append-only audit triggers and storage policies directly before declaring those controls verified. The current read-only checks did not establish trigger definitions or complete bucket policy behavior.

## 6. Delivery phases

### Phase A — Foundation and inventory (current)

- Keep production Firebase login and data path unchanged.
- Reconcile PR #11, PR #14 and the audit branch.
- Complete Firestore collection/subcollection and Storage object inventory.
- Confirm Development vs Production Supabase project refs and environment separation.
- Confirm Vercel runtime supports the chosen API deployment model. A prior Preview check returned 404 for `/api/health` and `/api/ai/status`, so Express routes must not be assumed to run on the current Vite deployment.

### Phase B — Schema and repository layer

- Add the private Firebase UID ↔ Supabase UUID mapping.
- Review schema constraints, FK indexes, RLS, grants, SECURITY DEFINER RPCs, triggers and Storage policies.
- Implement repositories for Workspace, Posts, Connections, Ads, Billing, Admin and Audit.
- Replace process-local stores with persistent PostgreSQL-backed repositories.
- Add integration tests using separate owner/manager/marketer/viewer/anonymous identities and at least two workspaces.

### Phase C — Auth and Workspace integration

- Complete Supabase Auth provider setup in Development.
- Add a server-verifiable identity mapping and membership lookup.
- Port protected API authorization before changing the default login.
- Add Workspace bootstrap and membership invitation/role flows.
- Run Firebase and Supabase auth paths in parallel only as a controlled migration preview; avoid uncontrolled dual writes.

### Phase D — Data and storage migration rehearsal

- Take and verify Firebase exports/backups before extraction.
- Transform data with deterministic ID mapping and an immutable migration manifest.
- Import into an isolated Supabase target in dependency order.
- Copy private Storage objects and verify checksums, object counts and references.
- Reconcile source/destination counts, financial totals, entitlement dates, media references and orphan records.
- Repeat the rehearsal from a clean target until the process is deterministic.

### Phase E — Preview acceptance

- Deploy to Vercel Preview only.
- Test signup/login/recovery/provider login, Workspace switching, role permissions, posts, media, connections, billing, admin and audit.
- Verify server-side Supabase connectivity without exposing secrets.
- Verify API health endpoints and logs; current Vite Preview's missing `/api/*` endpoints are a known blocker.
- Run security, integration, load and recovery tests.

### Phase F — Controlled cutover (requires separate explicit approval)

Before cutover, present a checklist with exact source/target projects, backup identifiers, record counts, downtime/write-freeze window, auth transition, DNS/deployment action, rollback command and responsible operator.

Only after approval:
- pause or freeze writes at the source for the agreed window
- take final exports and repeat delta migration
- verify reconciliation
- switch the production application to Supabase Auth and repositories
- run smoke tests and monitor errors, auth failures, tenant denials and payment/job consistency
- keep Firebase resources and backups intact during the rollback window

### Phase G — Firebase retirement (requires separate explicit approval)

Remove Firebase SDK, Auth, Firestore, Storage, App Check configuration/rules and credentials only after the rollback window closes and no production route depends on them. Preserve legally/operationally required historical exports and audit records.

## 7. Rollback principles

- Before cutover: revert the Preview deployment/branch; production Firebase remains authoritative.
- During cutover: if acceptance checks fail, restore the previous Vercel deployment and Firebase-backed runtime. Do not attempt ad hoc reverse writes.
- After Supabase accepts production writes: rollback requires a defined reverse-delta/export procedure or a forward fix. A simple application rollback alone can lose writes.
- Never drop or truncate source data as part of rollback.
- Keep backups, migration manifests and reconciliation reports until the approved retention period ends.

## 8. Explicitly not done

At preparation time:

- No Firebase user/data export or import was run.
- No Supabase schema, grants, RLS, RPC, Storage policy or Auth provider setting was changed in this planning step.
- No production environment variables were changed.
- No Vercel deployment, alias, production cutover or Firebase resource deletion was performed.
- No PR was merged.
- No claim is made that the current Vercel Vite deployment serves Express `/api/*` endpoints.

## 9. Immediate next implementation tasks

1. Finish the audit of current schema: triggers, Storage bucket policies, function grants and Security Advisor output.
2. Reconcile PR #11 (Next/Supabase foundation) and PR #14 (Supabase Auth preview) against the audit branch; produce one reviewed integration branch.
3. Add and test the private identity mapping design before wiring Supabase Auth into Workspace/API authorization.
4. Complete Firestore and Storage inventory with source-side read-only export metadata.
5. Replace in-memory Billing/Admin/Audit repositories in isolated slices, beginning with Billing and payment state.

