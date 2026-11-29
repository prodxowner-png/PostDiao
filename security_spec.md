# PostDiao Firestore Security Specification

## 1. Data Invariants
1. Every document inside `/workspaces/{workspaceId}` and all subcollections (`socialAccounts`, `adAccounts`, `posts`, `adCampaigns`, `automationRules`, `auditLogs`) belongs strictly to the workspace's `ownerId` verified via `get()` Master Gate on single-document operations and `resource.data.ownerId == request.auth.uid` on `list` queries.
2. External access tokens (`access_token_encrypted`, `refresh_token_encrypted`) are NEVER permitted in Firestore documents (blocked by strict `hasOnly()` allowlists).
3. `auditLogs` are strictly append-only (`update` and `delete` always denied).
4. `adCampaigns.dailyBudget` and `adAccounts.dailySpendCap` must be numeric and `>= 50`.
5. `createdAt` is strictly validated as `request.time` on create and immutable on update; `updatedAt` is strictly validated as `request.time` on create and update.
6. All standard writes require `request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read** on `/workspaces/ws_1/posts/post_1`.
2. **Cross-tenant workspace read/write** where `request.auth.uid != workspace.ownerId`.
3. **Shadow field injection ("Ghost Field")**: creating a `socialAccount` containing `access_token_encrypted: "secret"` or `isAdmin: true`.
4. **Unverified email spoof**: authenticated user with `email_verified: false` attempting to create a workspace or post.
5. **ID poisoning**: creating a document with a 200-char ID or invalid characters (`../admin`).
6. **Immutable field tampering**: updating `ownerId` or `createdAt` on an existing `adCampaign`.
7. **Timestamp forgery**: creating a post with client-supplied `createdAt` not equal to `request.time`.
8. **Financial guardrail bypass**: creating an `adCampaign` with `dailyBudget: 10` (`< 50`) or `adAccount` with `dailySpendCap: 0`.
9. **Audit log tampering**: attempting `update` or `delete` on `/workspaces/ws_1/auditLogs/log_1`.
10. **Terminal state bypass**: attempting to mutate a `completed` `adCampaign` back to `active` without admin override.
11. **Array flooding**: creating a `post` with `mediaUrls.size() > 10` or `targets.size() > 10`.
12. **Blanket list scraping**: listing `/workspaces/ws_1/posts` without `where('ownerId', '==', auth.uid)`.
