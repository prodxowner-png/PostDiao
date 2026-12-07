# PostDiao Technical Audit — Phase 8 Durable Workspace Provider Token Vault

Date: 2026-12-07

## Scope

Replaces the process-local encrypted provider-token Map with a durable Supabase/PostgreSQL-backed store on branch `audit/full-technical-audit-2026-12-07`.

The implementation follows the PostDiao Technical Blueprint v3.1 token invariants: AES-256-GCM encryption, separate Facebook/Instagram Page credentials and Meta Ads User credentials, and server-only token decryption.

## Changes

### 1. Additive database migration (not applied)

Added `supabase/migrations/20261207150000_workspace_provider_token_vault.sql`:

- Creates `public.workspace_provider_tokens` with Workspace, provider, account, token-kind, ciphertext, expiry, and actor metadata.
- Uses a composite unique key on `workspace_id, provider, account_id, token_kind`.
- Enables RLS with no user-facing policies.
- Revokes all table privileges from `PUBLIC`, `anon`, and `authenticated`.
- Grants only `SELECT/INSERT/UPDATE/DELETE` to `service_role`.
- The migration is additive and was committed to GitHub only. It has **not** been applied to any Supabase database.

Workspace IDs are stored as text to support the current Firebase Workspace identifiers while remaining compatible with UUID strings during the future Supabase Auth migration.

### 2. Server-only Supabase REST token repository

Added `src/lib/security/workspace-provider-token-vault.ts`:

- Uses Supabase Data REST API with server-only `SUPABASE_SECRET_KEY` (preferred) or legacy `SUPABASE_SERVICE_ROLE_KEY`.
- Accepts `SUPABASE_URL` or the existing `NEXT_PUBLIC_SUPABASE_URL` as the project URL.
- Supports durable upsert, exact-context read, Workspace-scoped token-map load, and token deletion.
- Rejects missing Supabase server credentials.
- Never returns token values in API responses or error messages.
- Ignores expired or malformed-expiry tokens.

### 3. Workspace-bound AES-GCM authenticated encryption

Updated `src/lib/crypto.ts`:

- Added optional AES-GCM Additional Authenticated Data (AAD) support without breaking existing call signatures.
- Provider-token AAD binds ciphertext to the Workspace ID, provider, account ID, token kind, and format version.
- Moving ciphertext to another Workspace/account/provider context causes decryption authentication to fail.

### 4. API and publishing integration

Updated `server.ts` and `src/lib/audit/workflow-integrity.ts`:

- LINE connection now persists the verified token to Supabase after the LINE API check succeeds.
- Immediate publishing loads only the current Workspace's encrypted credentials from Supabase.
- Publishing decrypts with the exact Workspace/provider/account context.
- Quick Boost and campaign status operations load the Meta Ad User Token from the matching Workspace/account row.
- Removed the process-memory token Map.
- Removed the fake sandbox-success fallback from Quick Boost. Missing credentials or unavailable token storage return a failure instead of simulating a live campaign.
- API errors do not disclose Supabase response bodies or token contents.

Added server environment placeholders to `.env.example`. No real secrets were added or changed.

## Automated validation

Validated code head commit `5edf56a4cc3188006f3cd961959dbcf98644f33e` (GitHub Actions CI run #120):

- Auth tests: **30 passed, 0 failed**
- Security tests: **16 passed, 0 failed**
- TypeScript `tsc --noEmit`: passed
- Vite production build: passed
- Vercel Preview: success

The security tests cover encryption key enforcement, AES-GCM AAD binding, Supabase server-key-only access, ciphertext persistence, exact Workspace context, expiry filtering, and Workspace token-map isolation.

## Development database inspection (read-only)

Inspected the linked Supabase development project **PostDiao**:

- Project ref: `gjimlcxwfblzpefnenks`
- Region: `ap-southeast-2`
- Status: `ACTIVE_HEALTHY`
- PostgreSQL: 17.12
- Existing migration history ends at `20261206131924 billing_persistence_v31`.
- Existing `public.social_accounts` and `public.ad_accounts` have RLS enabled.
- Read-only privilege checks confirm `anon` and `authenticated` cannot SELECT those token-bearing tables/columns; `service_role` can SELECT them.
- `public.workspace_provider_tokens` does not exist yet.
- Existing Workspace, social-account, and ad-account tables currently report zero rows.

Only read-only project metadata, migration-list, table metadata, and privilege queries were run. No schema, rows, secrets, or project settings were changed.

## Deployment and verification prerequisites

Before enabling durable token operations in a deployed environment:

1. Apply the additive migration to the inspected **development Supabase project** `gjimlcxwfblzpefnenks`, not Production. This step is waiting for explicit user confirmation.
2. Ensure the `public` schema is exposed to the Data API and the new table is reachable only through the explicit `service_role` grant. Supabase's current Data API defaults require explicit grants for newly created tables.
3. Configure `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (or legacy `SUPABASE_SERVICE_ROLE_KEY`), and `TOKEN_ENCRYPTION_KEY` in the non-production server environment.
4. Verify the migration, grants, RLS, and token upsert/read/delete against the development database using a non-production test Workspace.
5. Re-implement and test the Meta OAuth state flow so it binds the verified Firebase UID and Workspace before storing Page and Ad User tokens. Meta OAuth remains intentionally disabled.

Database-level verification of the new vault is pending because its migration has not been applied.

## Remaining risks / limitations

- **F-11: Code-level durable vault implementation is complete, but rollout is not complete.** No Supabase migration has been applied, and no deployed environment variables were configured. Until those are completed, LINE token persistence and live publishing/ads fail closed with a service-unavailable response.
- **F-12: High / Blocking remains open.** Meta OAuth start/callback remain disabled until durable, Workspace-bound one-time state and callback identity verification are implemented.
- Existing Firebase remains the current primary Auth/Workspace identity source in this branch. The future Supabase Auth migration is not completed by this work.

## Branch safety

All changes are on `audit/full-technical-audit-2026-12-07`. PR #15 remains open and unmerged. No Production deployment, Supabase schema change, Firestore rule change, or environment secret change was performed.
