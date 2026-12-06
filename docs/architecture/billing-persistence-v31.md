# PostDiao v3.1 Billing and Durable Persistence

**Status:** Implemented on migration branch; Production migration is pending explicit approval.
**Target database:** PostDiao Supabase Production — gjimlcxwfblzpefnenks
**Migration:** `20261206123553_billing_persistence_v31.sql`

## Scope and reuse

This migration extends the existing v3.1 UUID tenant schema. It does not restore the old Firebase UID / text workspace model and does not create duplicate token or audit stores.

- Reuses `workspaces` and `workspace_members` for tenant ownership and RBAC.
- Reuses `social_accounts` and `ad_accounts` for encrypted social / ad credentials.
- Reuses `ad_campaigns` and its unique `idempotency_key` for ad launch deduplication.
- Reuses `automation_rule_executions` and its unique `(rule_id, target_entity_id)` for Auto-Boost deduplication.
- Reuses append-only `audit_logs`; no update/delete capability is added to that table.

## Added database objects

| Object | Purpose | Client access |
|---|---|---|
| `plans` | Canonical plan catalogue and prices | Authenticated SELECT of active plans |
| `workspace_subscriptions` | One subscription and quota state per workspace | Workspace-member SELECT; writes through RPC / server |
| `payment_slips` | Immutable submission identity and review state | Workspace-member SELECT; submit/review through RPC |
| `founder_pass_meta` | Transactional 50-seat Founder Pass counter | Server role only |
| `oauth_states` | SHA-256 hashed, expiring, single-use OAuth state | Server role only |
| `payment-slips` Storage bucket | Private receipt image storage | Owner/manager upload, workspace-member read, orphan-only owner cleanup |

The migration adds `created_by`, `launch_error`, and `launch_reservation_expires_at` to `ad_campaigns`.

### Plan catalogue

The seed uses the exact current application catalogue, includes the 12 previously recorded early-adopter seats (38 of 50 remaining), and preserves existing database edits with `ON CONFLICT DO NOTHING`.

| Plan code | Price | Duration | AI quota / reset | Bot rules |
|---|---:|---:|---:|---:|
| `trial` | ฿0 | 7 days | 15 / 30 days | 2 |
| `starter_monthly` | ฿390 | 30 days | 60 / 30 days | 2 |
| `starter_yearly` | ฿3,900 | 365 days | 60 / 30 days | 2 |
| `pro_monthly` | ฿790 | 30 days | 250 / 30 days | Unlimited (-1) |
| `pro_yearly` | ฿7,900 | 365 days | 250 / 30 days | Unlimited (-1) |
| `founder_pass` | ฿3,990 | Lifetime | 100 / 30 days | 3 |

New workspaces receive a trial subscription from a database trigger. Existing workspaces are not bulk-reset: `get_or_create_workspace_subscription(uuid)` creates a trial row only when an existing workspace first requests its subscription and has no row.

## Security and transaction rules

### Billing

- Payment submission requires an authenticated, verified email and workspace role `owner` or `manager`.
- The private image must already exist in `payment-slips`, be in the same workspace folder, and be owned by the submitting user.
- The client sends a plan code, not an amount. `submit_payment_slip` reads the amount from `plans`.
- The transfer reference and object path are unique when supplied; a receipt image cannot be attached to multiple slips.
- Authenticated clients can read workspace slips but have no direct INSERT, UPDATE, or DELETE grant.
- The admin API verifies a verified Supabase user against `app_metadata.platform_role` (`owner_admin` / `finance_admin`) or the server-only `OWNER_EMAIL` / `ADMIN_EMAILS` allowlist before calling the service-role RPC.
- `review_payment_slip` locks the pending slip and performs review status, subscription entitlement, Founder Pass seat allocation, workspace plan tier, and append-only audit insertion in one transaction.
- A second approval/rejection of the same slip is rejected. A rejected slip requires a reason. A workspace can receive only one lifetime Founder Pass; duplicate approvals are rejected without consuming another seat. The initial counter is seeded at 12 approved seats, matching the existing Founder Pass store.
- Service role has read-only access to plans, subscriptions, payment slips, and Founder Pass metadata. It has no direct INSERT, UPDATE, DELETE, or TRUNCATE access to billing records; writes are confined to the narrowly scoped SECURITY DEFINER RPCs. OAuth state is server-insert-only and is consumed through its RPC.

### OAuth

- OAuth state is stored as a 64-character lowercase SHA-256 hash, never as raw state.
- `consume_oauth_state(text)` deletes and returns a valid state atomically; expired states are cleaned during consumption.
- Access tokens remain in the existing encrypted `social_accounts` / `ad_accounts` columns. This migration does not add a plaintext token store.

### Ad budget and idempotency

- `reserve_ad_campaign` locks the canonical `ad_accounts` row, requires both the app-level `is_active` flag and Meta `account_status=1`, and reads `daily_spend_cap` from PostgreSQL. No client-provided cap or current-budget value is trusted.
- Minimum daily budget is ฿50.
- Active campaigns and unexpired draft reservations count against the cap.
- A unique idempotency key returns the existing campaign rather than creating another one.
- Draft reservations expire after 10 minutes. Expiry changes the row to `error`, writes an audit event, and releases the reserved budget.
- `finalize_ad_campaign_launch` locks the ad account before the campaign (consistent lock order), requires all four Meta object IDs for `active` / `paused`, and rechecks the cap immediately before activation.
- A campaign should be created PAUSED at Meta. After all four IDs exist, finalize the database row as `paused`; then activate the Meta ad and finalize the database row as `active`. If activation fails, finalize as `error` and retain the error detail.

## Server API added

| Method | Endpoint | Behavior |
|---|---|---|
| GET | `/api/billing/plans` | Returns active plans from the database catalogue for an authenticated user |
| GET | `/api/billing/subscription?workspaceId=<uuid>` | Returns the caller's subscription and latest workspace payment slips with short-lived signed image URLs |
| POST | `/api/billing/payment-slips` | Multipart upload + transactional payment slip submission |
| GET | `/api/admin/payment-slips?status=pending` | Platform-admin-only slip list with short-lived signed image URLs |
| POST | `/api/admin/payment-slips/:id/review` | Platform-admin-only approve/reject; rejection requires a reason |

The server-only repository also exposes `incrementWorkspaceAiQuota`, `reserveAdCampaign`, and worker-only `finalizeAdCampaignLaunch`. Ad launch workers must create Meta objects paused and only then finalize/activate. The browser never receives the Supabase secret key.

These Next.js endpoints require a Supabase Auth session in the request cookies. They are not yet wired to the existing Vite / Express Firebase Auth client; no authentication bridge or production cutover is included in this PR.

## Environment contract

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY` fallback)
- `SUPABASE_SECRET_KEY` (preferred; legacy `SUPABASE_SERVICE_ROLE_KEY` fallback)
- `APP_MASTER_ENCRYPTION_KEY` or `TOKEN_ENCRYPTION_KEY` — server-only; TOKEN_ENCRYPTION_KEY uses 64 hex characters / 32 bytes
- `OWNER_EMAIL` and comma-separated `ADMIN_EMAILS` — server-only admin allowlist
- `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` for the future worker integration

Empty optional environment values are normalized to undefined by the Zod schemas. The AES-256-GCM helper now fails closed when neither encryption key is configured; it no longer falls back to a hardcoded default. Never commit real key values.

## Verification

The migration was applied to an isolated local PostgreSQL database after replaying all six already-applied v3.1 migrations. The SQL integration test covers:

- Trial creation, lazy subscription creation, and the 16th AI quota request being rejected.
- Private receipt ownership, duplicate transfer reference rejection, and viewer role denial.
- Direct client billing writes denied; service role has no direct billing-table writes; workspace deletion is blocked while payment history exists.
- Atomic paid-plan approval, one-Founder-Pass-per-workspace enforcement, and the 12-to-13 seat increment without double counting.
- Re-review denied; audit logs remain append-only.
- OAuth state is consumed exactly once.
- Ad campaign idempotency, inactive-account denial, cap enforcement, activation recheck, and expired reservation cleanup + audit.

CI replays all tracked migrations and this test against an ephemeral PostgreSQL 17 service. The bootstrap file provides minimal local `auth` and `storage` platform stubs; this validates SQL logic, RLS/grants and transactional behavior, but does not replace a real Supabase Auth/Storage API smoke test.

## Production release gate

**This migration has not been applied to Production.** It adds tables, policies, a private Storage bucket, RPCs, and columns to `ad_campaigns`. Before applying it to Production:

1. Review this migration and its expected API behavior.
2. Confirm the current app's plan catalogue is still the source of truth.
3. Confirm `OWNER_EMAIL` / `ADMIN_EMAILS` are set in Vercel for the Next.js admin endpoints.
4. Confirm the Supabase secret key is stored only in server-side Vercel environment variables.
5. Confirm no existing ciphertext depends on the former insecure default key; if any does, re-encrypt it with the new managed key before cutover.
6. Take/verify the normal database backup and rollback plan.
7. Obtain explicit approval for the Production DDL migration.

No existing rows are bulk-migrated or deleted by this migration. It does seed plan rows and one Founder Pass metadata row, creates trial subscriptions for newly created workspaces, and adds three nullable columns to `ad_campaigns`.

## Rollback strategy

The migration is additive, but payment and OAuth data must not be discarded as a routine rollback.

- **Before application deployment / before any rows or files are written:** if the migration itself fails, PostgreSQL/Supabase migration transaction rollback should leave no partial DDL. If a successfully applied migration must be fully removed while the new tables are still empty, prepare a separate reviewed rollback migration that removes its functions, policies, bucket, tables, and added columns. Dropping the tables also drops any financial or audit-related records, so this requires a separate explicit approval.
- **After the app has written subscriptions, payment slips, Founder Pass allocations, OAuth states, or uploaded receipt files:** roll back the application code only and leave the additive database objects and private files in place. Fix forward with a new migration. Do not drop payment history, the Founder Pass counter, or the private bucket.
- Never delete or edit the six already-applied Production migration records. The pending migration must remain a separate versioned change.

The Next.js endpoints use Supabase Auth cookies and are not yet integrated with the existing Vite / Express Firebase Auth flow. Rollback of this branch therefore does not require switching the current production frontend or authentication provider.

## Vercel deployment gate

The connected Vercel account currently exposes `prodx-pos-org` and `prodx-owner-console`; both are configured as Vite projects. Neither project was changed. Do not switch either existing project to Next.js as part of this migration. Create a separate Next.js staging project before deploying this App Router foundation.

The current Vercel environment-name inventory includes the Supabase URL/publishable/secret-key variables on the existing owner-console project, but does not include `APP_MASTER_ENCRYPTION_KEY` or `TOKEN_ENCRYPTION_KEY`. Configure one of those keys in the new server-side deployment environment before any code path that encrypts or decrypts provider/system secrets is deployed. Do not reuse the removed public fallback key.
