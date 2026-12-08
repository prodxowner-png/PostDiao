# Supabase Auth Migration — PostDiao

## Scope of this branch

This branch adds an isolated Supabase Auth service contract, React auth context, and a protected-route boundary. It does **not** replace Firebase Auth in the production application yet.

The existing application is still Firebase-first:
- `src/lib/firebase.ts` initializes Firebase Auth and Firestore.
- `src/context/WorkspaceContext.tsx` exposes Firebase `User`, Firebase login methods, MFA, phone auth, and Firestore workspace bootstrap.
- `src/App.tsx` uses that context to decide whether to render `LoginView` or the authenticated application.
- `server.ts` verifies Firebase ID tokens for protected server APIs.

Replacing only the login UI would break server authorization and workspace bootstrap.

## Added building blocks

- `src/lib/supabase/auth.ts`: email/password, Google OAuth, SMS OTP, OTP verification, sign-out, E.164 validation, and safe same-origin redirect handling.
- `src/context/SupabaseAuthContext.tsx`: verified-claims state and auth-state subscription.
- `src/components/auth/ProtectedRoute.tsx`: loading/error/unauthenticated boundary. This is a client-side navigation guard only; RLS and server-side token verification remain mandatory.
- `src/components/auth/SupabaseAuthPreview.tsx`: isolated preview UI for Email/Password, Google OAuth, and Phone OTP. It is not the production login route.
- `src/lib/auth/supabase-jwt.ts`: standalone Supabase access-token verifier for asymmetric ES256, RS256, and EdDSA signing keys. It validates signature, issuer, audience, expiry, subject UUID, and authenticated role; refreshes unknown `kid` with a bounded cooldown to avoid attacker-triggered JWKS request amplification; and caches JWKS for no more than nine minutes.
- `src/lib/auth/supabase-jwt.test.ts`: generated-key tests for valid signatures, tampering, claims rejection, and key rotation behavior.
- `src/lib/supabase/auth.test.ts`: tests for phone validation, email normalization, OAuth callback safety, and redirect allowlisting.

The Supabase SDK dependency and Bun lockfile are included in this branch. `src/lib/supabase/client.ts` now creates the browser client from the public Vite environment variables; it remains `null` until both values are supplied at build time. The React provider accepts that configured client by dependency injection. The verifier intentionally rejects symmetric HS256 tokens; for projects using a legacy shared signing secret, use the Supabase Auth `/auth/v1/user` endpoint to validate the token rather than implementing shared-secret verification in this server.

## Identity and data findings

Read-only inspection of the connected Supabase project found:
- `workspaces.created_by` is nullable UUID.
- `workspace_members.user_id` is non-null UUID.
- `audit_logs.actor_id` is nullable UUID.
- `workspace_members` also has a role enum and workspace UUID foreign key.
- At inspection time, `auth.users`, `workspace_members`, and `workspaces.created_by` each had zero rows in the queried production project.

The zero-row result is only a point-in-time observation. It is not permission to alter production.

Firebase UIDs must not be assumed to be UUIDs. Do not cast Firebase UIDs into UUID columns. Before migrating real users, build an explicit, audited identity map from Firebase UID to Supabase Auth UUID and reconcile every workspace membership and owner relationship. Preserve audit history: do not rewrite append-only audit log events merely to replace historical actor IDs; add a separately governed identity-resolution layer for legacy actors if required.

## Required migration phases

1. **Sandbox and inventory** — snapshot schema, policies, triggers, SECURITY DEFINER functions, server API auth paths, Firebase user count, and workspace membership counts. Use a Supabase development branch or isolated project; never run this against production during development.
2. **Identity mapping** — define a reviewed mapping table with unique Firebase UID and Supabase user UUID. Import/verify user credentials through a supported migration process; do not copy password hashes without validating supported hash formats and provider linking behavior.
3. **Provider setup** — configure Email/Password, Google OAuth credentials and redirect allowlists, and an SMS provider (Twilio, MessageBird, or Vonage), rate limits, CAPTCHA, and phone country-code policy. These are dashboard/provider secrets and must not be committed.
4. **Server authorization** — integrate the standalone verifier into Express middleware only after the identity map and Workspace authorization source are ready. The current Firebase-only `authenticateAiWorkspace` still proves ownership through Firestore; a Supabase token cannot be substituted there until the server can verify Supabase membership/ownership independently. Keep Firebase verification available during the controlled overlap window. Never trust a client-supplied user ID or workspace ID.
5. **Workspace/RLS cutover** — update membership references only through a reviewed migration with backups, transaction plan, uniqueness checks, and rollback. Preserve role checks and append-only audit guarantees. Do not weaken RLS or grants.
6. **UI cutover** — integrate `SupabaseAuthProvider` at the root, replace Firebase-only login calls, wire `ProtectedRoute` around private routes, and update workspace bootstrap to use the Supabase UUID.
7. **Verification and rollout** — test all three providers, email verification/reset, OAuth callback, SMS rate limits, refresh/expiry, sign-out/revocation, multi-workspace isolation, role boundaries, server API 401/403, and audit append-only behavior. Roll out behind a feature flag with a documented rollback to Firebase auth.

## Environment variables (local / Vercel Preview only)

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
VITE_SUPABASE_AUTH_PREVIEW_ENABLED=true
```

Never expose a Supabase secret/service-role key in Vite variables. The publishable key is intended for browser use; RLS remains the authorization boundary.

Set `VITE_SUPABASE_AUTH_PREVIEW_ENABLED=true` only in a Vercel Preview environment while testing. Visit `/auth/supabase-preview`. Keep this flag unset in Production; the normal Firebase login route remains the default.

## Manual dashboard configuration required before end-to-end provider tests

- Auth > Providers: enable Email and Google; configure OAuth client ID/secret.
- Auth > Providers > Phone: enable SMS and configure a supported SMS provider.
- Auth > URL Configuration: add exact local and Preview callback URLs; do not use wildcard production redirects.
- Configure CAPTCHA and rate limits for phone OTP.
- Confirm email confirmation policy and templates.

No dashboard Auth provider settings, production SQL, production migrations, user records, Firebase settings, Vercel environment variables, or production routes were changed by this branch. The server verifier is currently a tested utility and is not yet wired to any production API route.
