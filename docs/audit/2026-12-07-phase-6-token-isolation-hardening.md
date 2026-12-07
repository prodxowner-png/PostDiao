# PostDiao Technical Audit — Phase 6 Token Isolation Hardening

Date: 2026-12-07

## Scope

Follow-up hardening for F-11/F-12 on branch `audit/full-technical-audit-2026-12-07`, after Phase 5 Workspace API authorization.

This is an interim fail-closed remediation. It does not claim durable token persistence is complete.

## Changes

### 1. Encryption key is mandatory

Updated `src/lib/crypto.ts`:

- Removed the process-generated ephemeral fallback encryption key.
- `encryptToken` and `decryptToken` now require a valid `TOKEN_ENCRYPTION_KEY` environment value when no explicit test override is supplied.
- The key must be exactly 64 hexadecimal characters (32 bytes).
- Missing or malformed keys fail closed instead of creating ciphertext that becomes undecryptable after a process restart.

Added `src/lib/security/crypto.test.ts` covering round-trip encryption, missing-key failure, malformed-key failure, and AES-GCM tamper detection.

### 2. Interim Workspace token isolation

Updated `server.ts`:

- LINE credentials are stored under `workspace:{workspaceId}:line:{platformAccountId}`.
- Publishing builds a request-scoped token map containing only the current Workspace's token entries.
- Quick Boost and campaign status lookups use only Workspace-prefixed ad-token keys.
- Removed the global `meta_user_latest` fallback from ad operations.
- Publishing and ad-launch idempotency keys are namespaced by Workspace.

Updated `src/lib/audit/workflow-integrity.ts` so an authenticated publish request with no Workspace-scoped provider token fails. It no longer returns a simulated sandbox success for a protected publish operation.

Added a security regression test proving missing Workspace-scoped publish credentials produce a failed result rather than a fake successful publish.

### 3. Meta OAuth fail-closed while state is not Workspace-bound

The existing OAuth callback cannot reliably identify the Firebase user and Workspace that initiated the flow. Until F-12 binds OAuth state to a verified user/Workspace and consumes it durably:

- `GET /api/oauth/meta/start` returns `503 meta_oauth_workspace_binding_required`.
- `GET /api/oauth/meta/callback` redirects to a workspace-binding error.
- `GET /api/oauth/meta/synced` remains authenticated and returns `503 meta_workspace_scope_unavailable`.

This temporarily disables Meta OAuth connection/sync and live Meta ad operations. It prevents the old global process cache from being used as a cross-Workspace credential source.

## CI validation

Validated code head commit `0d67b028a8f729b92c6ce1370c4d77a337a1506f` (GitHub Actions CI run #104):

- Auth tests: **30 passed, 0 failed**
- Security tests: **7 passed, 0 failed**
- TypeScript `tsc --noEmit`: passed
- Vite production build: passed

Existing non-blocking build warnings remain for `__dirname` in `vite.config.ts` and the JavaScript chunk exceeding 500 kB.

## Remaining F-11/F-12 work

- **F-11 remains Critical / Blocking:** `encryptedTokenVault` is still an in-memory Map. LINE credentials are now Workspace-keyed, and global token fallbacks are removed, but tokens are not persisted durably. A process restart still loses them. The encryption key's presence in Vercel/Production environment settings has not been checked or changed.
- **F-12 remains High / Blocking:** OAuth state is no longer stored in the old process-local map, but the replacement durable state flow has not yet been implemented. Meta OAuth remains intentionally disabled until the flow can bind the verified Firebase UID and Workspace, compare the callback state/cookie, and atomically consume a one-time state record.
- A durable secret store and an explicit deployment/environment migration plan are still required before re-enabling Meta OAuth, publishing, or live ads.

## Branch safety

All changes are on `audit/full-technical-audit-2026-12-07`. PR #15 remains open and unmerged. No Production deployment, Firestore rules change, database migration, or environment secret change was performed.
