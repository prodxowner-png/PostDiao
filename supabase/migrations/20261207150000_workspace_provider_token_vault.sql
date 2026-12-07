-- Durable, encrypted provider credentials scoped to a PostDiao Workspace.
-- This migration is additive. It does not migrate or delete legacy in-memory tokens.

CREATE TABLE IF NOT EXISTS public.workspace_provider_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id text NOT NULL,
  provider text NOT NULL CHECK (provider IN ('facebook', 'instagram', 'line', 'meta')),
  account_id text NOT NULL,
  token_kind text NOT NULL CHECK (token_kind IN ('page_access', 'channel_access', 'user_access')),
  encrypted_token text NOT NULL,
  token_expires_at timestamptz,
  created_by_uid text NOT NULL,
  updated_by_uid text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workspace_provider_tokens_provider_kind_check CHECK (
    (provider IN ('facebook', 'instagram') AND token_kind = 'page_access')
    OR (provider = 'line' AND token_kind = 'channel_access')
    OR (provider = 'meta' AND token_kind = 'user_access')
  ),
  CONSTRAINT workspace_provider_tokens_workspace_provider_account_kind_key
    UNIQUE (workspace_id, provider, account_id, token_kind)
);

COMMENT ON TABLE public.workspace_provider_tokens IS
  'Server-only AES-256-GCM encrypted provider credentials, isolated by Workspace and provider account.';
COMMENT ON COLUMN public.workspace_provider_tokens.workspace_id IS
  'Workspace identifier stored as text to support the current Firebase Workspace IDs and future UUID-based Supabase Workspaces.';
COMMENT ON COLUMN public.workspace_provider_tokens.encrypted_token IS
  'AES-256-GCM ciphertext in ivHex:authTagHex:cipherHex format; plaintext must never be stored.';
COMMENT ON COLUMN public.workspace_provider_tokens.token_kind IS
  'Separates Page access, LINE channel access, and Meta Ad User access credentials.';

ALTER TABLE public.workspace_provider_tokens ENABLE ROW LEVEL SECURITY;

-- No anon/authenticated policies or grants exist. Only trusted server-side code
-- holding a Supabase secret/service-role key can access this table.
REVOKE ALL ON TABLE public.workspace_provider_tokens FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.workspace_provider_tokens
  TO service_role;
