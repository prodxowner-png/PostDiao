# Supabase Migration Inventory

**Verified:** 2026-12-06  
**Project:** PostDiao Production — `gjimlcxwfblzpefnenks`

## Active migrations

The six SQL files in `supabase/migrations/` were restored from the exact statement text recorded in the connected database's `supabase_migrations.schema_migrations` table. Their versions and names match the remote migration history.

| Version | Migration | State |
|---|---|---|
| `20261206105026` | `0001_initial_schema` | Applied in Production |
| `20261206105051` | `0002_phase2_ads` | Applied in Production |
| `20261206113011` | `add_missing_foreign_key_indexes` | Applied in Production |
| `20261206113349` | `revoke_public_default_privileges` | Applied in Production |
| `20261206114025` | `revoke_public_function_execute` | Applied in Production |
| `20261206114448` | `revoke_storage_default_privileges` | Applied in Production |

These files document changes already applied. Do not re-run them manually against Production. Use the Supabase migration workflow for future schema changes and verify remote migration history after each application.

## Archived SQL references

The following files are retained under `docs/legacy-migrations/` and are intentionally excluded from the active Supabase migration directory:

- `20260401_billing_promptpay_reference.sql` — legacy billing reference; its policies depend on `workspaces.owner_id`, which is not part of the v3.1 workspace schema.
- `20261129000001_postdiao_owner_admin_reference.sql` — legacy owner/admin schema; it is not present in the connected Production migration history and has not been approved for application to the v3.1 database.

Do not move either file back into `supabase/migrations/` without reviewing and porting its required data model, RLS, grants, and audit behavior into a new versioned migration.

## Migration runner

`scripts/run-admin-migration.mjs` is a safety check only. `bun run db:admin-setup` performs a dry run and prints `NOT APPLIED`. The script does not read database URLs, load secrets, open PostgreSQL connections, or execute SQL. Direct apply mode is intentionally refused.

Migration runner regression tests are in `scripts/run-admin-migration.test.mjs` and run through `bun run test:migrations`.
