# PostDiao Technical Audit — Phase 7 AI Demo and Rate-Limit Guard

Date: 2026-12-07

## Scope

Addresses the public-Production portion of F-13 on branch `audit/full-technical-audit-2026-12-07`.

## Changes

### 1. Demo identity is disabled in Production

The shared Express workspace-auth wrapper now permits fixed demo-workspace access only when `NODE_ENV !== 'production'`. In Production, `x-demo-mode: 1` cannot bypass Firebase Bearer verification for AI endpoints.

Sensitive non-AI endpoints continue to pass `allowDemo: false` explicitly.

### 2. AI generation rate limiting

Added `src/lib/security/rate-limit.ts` with a bounded fixed-window limiter and tests.

Both endpoints now share a per-verified-UID + Workspace limit:

- `POST /api/ai/generate-captions`
- `POST /api/ai/generate-hashtags`

Limit: **12 requests per 60 seconds** per verified identity/Workspace. Requests over the limit receive HTTP 429 and a `Retry-After` header.

The in-memory limiter is bounded to 5,000 keys and prunes expired entries.

## CI validation

Validated code head commit `fe20431f204b8a7e7b8392c190d876fb4c444b34` (GitHub Actions CI run #108):

- Auth tests: **30 passed, 0 failed**
- Security tests: **10 passed, 0 failed**
- TypeScript `tsc --noEmit`: passed
- Vite production build: passed
- Vercel Preview status for this code commit: success

## Remaining limitation

The limiter is process-local. It is defense-in-depth, not a distributed rate limit; it resets on process restart and does not coordinate across serverless instances. Before public Production launch, add an edge/shared-store rate limit (for example, Vercel/Cloudflare or a managed Redis-backed limiter). Therefore F-13 is partially remediated, not fully closed.

## Branch safety

All changes are on `audit/full-technical-audit-2026-12-07`. PR #15 remains open and unmerged. No Production deployment, database migration, Firestore rules change, or environment secret change was performed.
