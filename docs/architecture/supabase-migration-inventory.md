# Supabase Migration Inventory

**Verified:** 2026-12-06  
**Project:** PostDiao Production — gjimlcxwfblzpefnenks

## Production migration history

The first six SQL files in `supabase/migrations/` were restored from the exact statement text recorded in the connected Production database's `supabase_migrations.schema_migrations` table. Their versions and names match the remote migration history.

| Version | Migration | State |
|---|---|---|
| `20261206105026` | `0001_initial_schema` | Applied in Production |
| `20261206105051` | `0002_phase2_ads` | Applied in Production |
| `20261206113011` | `add_missing_foreign_key_indexes` | Applied in Production |
| `20261206113349` | `revoke_public_default_privileges` | Applied in Production |
| `20261206114025` | `revoke_public_function_execute` | Applied in Production |
| `20261206114448` | `revoke_storage_default_privileges` | Applied in Production |
| `20261206123553` | `billing_persistence_v31` | **Pending review and explicit Production approval** |

Do not re-run the first six files manually against Production. They document changes already applied. The seventh file is a proposed additive migration and has **not** been applied to Production.

## Pending v3.1 persistence migration

`20261206123553_billing_persistence_v31.sql` adds:

- Canonical plan catalogue, workspace subscriptions, AI quota accounting, and Founder Pass seat counter seeded with the 12 existing early-adopter seats.
- Payment slip records with server-priced submissions, single-use review, private Storage receipts, and append-only audit events.
- Hashed, expiring, single-use OAuth state; encrypted tokens remain in existing `social_accounts` and `ad_accounts`.
- Atomic ad budget reservation and activation checks using the database's `daily_spend_cap`, idempotency keys, and expiring draft reservations.
- No legacy Firebase identity model, duplicate token vault, or mutable audit table.

The detailed design and production release gate are in `docs/architecture/billing-persistence-v31.md`.

## Local / CI verification

- `supabase/tests/pg-bootstrap.sql` creates minimal Supabase-compatible `auth` and `storage` platform objects for an ephemeral PostgreSQL test database only.
- `supabase/tests/billing_persistence_v31.test.sql` exercises subscription, quota, payment, private storage, RLS/grants, append-only audit, OAuth state, and ad budget invariants.
- CI replays every tracked migration against ephemeral PostgreSQL 17 before running the SQL integration test.
- Local PostgreSQL 16 replay and functional tests passed. These tests do not replace a live Supabase Auth/Storage smoke test.

## Archived SQL references

The following files are retained under `docs/legacy-migrations/` and intentionally excluded from the active Supabase migration directory:

- `20260401_billing_promptpay_reference.sql` — legacy billing reference; its policies depend on `workspaces.owner_id`, which is not part of the v3.1 workspace schema.
- `20261129000001_postdiao_owner_admin_reference.sql` — legacy owner/admin schema; it is not present in the connected Production migration history and has not been approved for application to the v3.1 database.

Do not move either file back into `supabase/migrations/` without reviewing and porting its required data model, RLS, grants, and audit behavior into a new versioned migration.

## Migration runner

`scripts/run-admin-migration.mjs` is a safety check only. `bun run db:admin-setup` performs a dry run and prints `NOT APPLIED`. It does not read database URLs, load secrets, open PostgreSQL connections, or execute SQL. Direct apply mode is intentionally refused.

Migration runner regression tests are in `scripts/run-admin-migration.test.mjs` and run through `bun run test:migrations`.
