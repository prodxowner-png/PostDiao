# PostDiao Technical Audit — Phase 5 Workspace API Authorization

Date: 2026-12-07

## Scope

Implemented on branch `audit/full-technical-audit-2026-12-07` for PR #15. This phase addresses F-10 by requiring verified Firebase identity, authoritative Workspace ownership, and resource-to-Workspace checks on sensitive Express APIs.

Audited source files: `server.ts`, `src/context/WorkspaceContext.tsx`, `firestore.rules`, and the new workspace authorization helper/tests.

No Production deployment, hosted database, Firestore rules, secrets, or migrations were changed.

## Authorization model confirmed from source

The current Firestore rules define `workspaces/{workspaceId}.ownerId` as the authoritative owner and gate workspace/subcollection reads through that owner. The inspected rules do not define a separate workspace-membership collection or member roles. Therefore, this remediation authorizes the existing owner model only; it does not invent Editor/Viewer membership semantics.

## Changes

### 1. Shared Firebase workspace authorization

Added `src/lib/auth/workspace-authorization.ts`.

- Verifies the supplied Firebase ID token through Identity Toolkit `accounts:lookup`.
- Uses the resulting Firebase UID as the caller identity.
- Reads `workspaces/{workspaceId}` through Firestore REST using the same user ID token, so deployed Firestore rules remain the access boundary.
- Requires the Firestore `ownerId` to equal the verified Firebase UID.
- Derives workspace name and email from Firebase/Firestore responses, not request JSON.
- Demo access is permitted only when explicitly enabled and only for the two fixed demo workspace IDs. Sensitive API routes pass `allowDemo: false`.

Added `src/lib/auth/workspace-authorization.test.ts` for missing bearer, invalid token, cross-owner access, Firestore denial, verified owner success, and fixed demo-workspace behavior.

### 2. Sensitive Express API routes

Require verified Workspace ownership before proceeding:

- `POST /api/connections/line`
- `POST /api/posts/publish`
- `POST /api/ads/quick-boost`
- `PATCH /api/ads/campaigns/:platformCampaignId/status`
- `PATCH /api/ads/rules/:id`
- `POST /api/ads/evaluate-workers`
- `GET /api/billing/status`
- `POST /api/billing/sync-workspace`
- `POST /api/billing/submit-slip`
- `GET /api/oauth/meta/synced`

Additional resource ownership checks:

- Publishing targets must resolve to active social-account documents in the authenticated Workspace and match the requested platform/account IDs.
- Quick Boost verifies the active ad account, active Facebook Page, post, and published post target against Workspace-owned Firestore documents.
- Quick Boost derives the account's daily spend cap and currency from Firestore, and calculates active daily spend from an owner-authorized Firestore query. Client-supplied spend totals, caps, and currency are no longer used as authority.
- Publishing and ad-launch idempotency keys are namespaced by Workspace to prevent cross-Workspace collisions in the current process-local registry.
- Campaign status changes verify the campaign and its ad account belong to the authenticated Workspace.
- Automation-rule updates verify the rule document belongs to the authenticated Workspace.

### 3. Billing identity and entitlement boundaries

- Billing status requires a verified Workspace owner and no longer falls back to the public demo Workspace.
- Slip submission derives `ownerId`, submitter email, and Workspace name from verified Firebase/Firestore identity. Client-supplied owner/email/name values are not accepted as authority.
- Subscription mirror refresh accepts only a Workspace ID, verifies the owner, reads the authoritative subscription document from Firestore using the user's ID token, validates its fields, and only then refreshes the server-side guardrail mirror. Client-supplied plan/status/quota fields are ignored.

### 4. Fail-closed Meta snapshot

The current Meta token and connected-asset cache is still global process memory. `GET /api/oauth/meta/synced` now requires a verified Workspace owner but returns `503 meta_workspace_scope_unavailable` instead of returning a global asset snapshot. This endpoint remains intentionally unavailable until the tenant-scoped credential and OAuth-state work in F-11/F-12 is completed.

### 5. Client integration

`src/context/WorkspaceContext.tsx` now sends Firebase Bearer tokens and Workspace/resource identifiers to the protected endpoints. Demo headers are not accepted by these sensitive routes.

## CI and Preview validation

Validated the PR merge ref for code head commit `4f01c8a920491d857d4b4f62181182a2be1f2c98` (CI run #95):

- Auth tests: **30 passed, 0 failed**
- Security tests: **2 passed, 0 failed**
- TypeScript `tsc --noEmit`: passed
- Vite production build: passed
- Vercel status check: success

Non-blocking existing build warnings remain for `__dirname` in `vite.config.ts` and the JavaScript chunk exceeding 500 kB. GitHub Actions also reports the existing Node.js 20 action deprecation notice.

## Remaining blockers / limitations

F-10 is materially remediated in the branch, but this does not make the application Production-ready:

- **F-11 Critical / Blocking:** provider tokens and idempotency state remain in global process memory. Workspace/resource checks reduce unauthorized cross-tenant API access, but durable tenant-scoped credential storage and removal of global token fallbacks are still required before enabling publishing/ads in Production.
- **F-12 High / Blocking:** Meta OAuth state remains process-local and is not bound to the initiating Firebase user/Workspace. The Meta synced-assets endpoint remains fail-closed until this is fixed.
- **F-03 Critical / Blocking:** billing/subscription/slip stores remain process-local and need durable transactional persistence. Slip verification and the Firestore payment-slip/subscription state still need an end-to-end consistency review.
- **F-13 Medium / Blocking for public Production:** AI demo bypass and rate limiting remain follow-up work.
- **F-15 Medium / Blocking for financial/admin Production:** admin audit log remains process-local.
- Hosted Firestore rules, live Firebase configuration, Staging E2E, and Production environment were not inspected or modified.

## Branch safety

All changes are on `audit/full-technical-audit-2026-12-07`. PR #15 remains open and unmerged. No Production deployment, database migration, hosted Firestore rules update, or secret change was performed.
