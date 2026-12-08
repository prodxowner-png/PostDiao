# PostDiao Billing: Supabase Source of Truth

## Identity boundary

Firebase Authentication remains the identity provider. Every authenticated billing or AI request must carry a Firebase ID token. The server verifies the token and confirms the Firebase workspace owner before calling Supabase.

The Supabase `service_role` key is server-only. It must never be exposed through a `VITE_*` variable, browser bundle, client config, or logs.

## Supabase persistence

The PostDiao Supabase project is the source of truth for:

- Workspace subscription state and plan limits.
- Payment slip submissions and review decisions.
- AI quota reservations and finalization.
- Founder Pass approved-seat accounting.
- Append-only billing audit events.

Firebase workspace IDs and owner UIDs are mapped to PostgreSQL workspace UUIDs in the non-exposed `private` schema. Payment slip files are stored in the private `payment-slips` Storage bucket; clients receive short-lived signed URLs only.

The private billing tables have RLS enabled and no client policies. Direct table grants are revoked. Public RPC wrappers are executable only by `service_role`; backend routes must perform Firebase authentication and authorization before invoking them.

## Required server environment

Set these only in the server runtime's encrypted environment variables:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Do not add either value to client-side environment variables. `.env.example` contains placeholders only.

## Cutover safety

Do not deploy or merge the billing cutover until the existing Firebase/Firestore billing records have been inventoried and any active subscriptions, pending slips, and quota state have been reconciled into Supabase. The migration must preserve existing paid entitlements and pending payment evidence.

The current database migration is additive. Application rollback means routing requests back to the previous billing implementation while retaining the new tables, storage objects, and audit events. Do not drop billing tables or delete payment evidence as part of rollback.

## Operational blockers before production cutover

1. Configure the two server-only environment variables on the actual PostDiao hosting project.
2. Verify the Firebase/Firestore source data and run an auditable backfill/reconciliation.
3. Run the repository CI checks (auth tests, security tests, TypeScript typecheck, and production build).
4. Run authenticated end-to-end tests for status, slip upload/review, AI quota reservation/release, and Founder Pass seat concurrency.
5. Verify a production-like preview before merging.
