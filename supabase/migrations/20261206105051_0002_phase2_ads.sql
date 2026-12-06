
CREATE TABLE public.ad_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  platform public.social_platform NOT NULL DEFAULT 'facebook',
  platform_ad_account_id text NOT NULL,
  account_name text NOT NULL,
  currency text NOT NULL DEFAULT 'THB',
  account_status integer NOT NULL DEFAULT 1,
  access_token_encrypted text NOT NULL,
  token_expires_at timestamptz,
  daily_spend_cap numeric(12,2) NOT NULL DEFAULT 5000.00 CHECK (daily_spend_cap > 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, platform, platform_ad_account_id),
  UNIQUE (id, workspace_id)
);

ALTER TABLE public.ad_campaigns
  ADD COLUMN ad_account_id uuid REFERENCES public.ad_accounts(id) ON DELETE SET NULL,
  ADD COLUMN platform_adset_id text,
  ADD COLUMN platform_creative_id text,
  ADD COLUMN platform_ad_id text,
  ADD COLUMN preset_key text,
  ADD COLUMN start_time timestamptz,
  ADD COLUMN end_time timestamptz,
  ADD COLUMN triggered_by_rule_id uuid REFERENCES public.automation_rules(id) ON DELETE SET NULL,
  ADD COLUMN idempotency_key text UNIQUE;

CREATE TABLE public.ad_insights_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  ad_campaign_id uuid NOT NULL,
  snapshot_date date NOT NULL,
  spend numeric(12,2) NOT NULL DEFAULT 0,
  impressions integer NOT NULL DEFAULT 0,
  reach integer NOT NULL DEFAULT 0,
  clicks integer NOT NULL DEFAULT 0,
  ctr numeric(8,4) NOT NULL DEFAULT 0,
  cpc numeric(12,2) NOT NULL DEFAULT 0,
  post_engagements integer NOT NULL DEFAULT 0,
  messaging_conversations_started integer NOT NULL DEFAULT 0,
  cost_per_message numeric(12,2),
  raw_actions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(raw_actions) = 'array'),
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ad_campaign_id, snapshot_date),
  FOREIGN KEY (ad_campaign_id, workspace_id)
    REFERENCES public.ad_campaigns(id, workspace_id) ON DELETE CASCADE
);

CREATE TABLE public.automation_rule_executions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  rule_id uuid NOT NULL,
  target_entity_type text NOT NULL,
  target_entity_id uuid NOT NULL,
  result_status text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rule_id, target_entity_id),
  FOREIGN KEY (rule_id, workspace_id)
    REFERENCES public.automation_rules(id, workspace_id) ON DELETE CASCADE
);

CREATE INDEX workspaces_created_by_idx ON public.workspaces(created_by);
CREATE INDEX posts_created_by_idx ON public.posts(created_by);
CREATE INDEX post_targets_post_workspace_idx ON public.post_targets(post_id, workspace_id);
CREATE INDEX post_targets_social_workspace_idx ON public.post_targets(social_account_id, workspace_id);
CREATE INDEX audit_logs_actor_id_idx ON public.audit_logs(actor_id);

CREATE INDEX ad_accounts_workspace_idx ON public.ad_accounts(workspace_id);
CREATE INDEX ad_campaigns_ad_account_idx ON public.ad_campaigns(ad_account_id);
CREATE INDEX ad_campaigns_triggered_rule_idx ON public.ad_campaigns(triggered_by_rule_id);
CREATE INDEX ad_insights_workspace_date_idx ON public.ad_insights_snapshots(workspace_id, snapshot_date DESC);
CREATE INDEX ad_insights_campaign_date_idx ON public.ad_insights_snapshots(ad_campaign_id, snapshot_date DESC);
CREATE INDEX automation_executions_workspace_created_idx
  ON public.automation_rule_executions(workspace_id, created_at DESC);
CREATE INDEX automation_executions_rule_idx ON public.automation_rule_executions(rule_id);

CREATE TRIGGER ad_accounts_updated_at BEFORE UPDATE ON public.ad_accounts
FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.ad_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_insights_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_rule_executions ENABLE ROW LEVEL SECURITY;

CREATE POLICY ad_accounts_select_member ON public.ad_accounts
FOR SELECT TO authenticated USING (private.is_workspace_member(workspace_id));
CREATE POLICY ad_insights_select_member ON public.ad_insights_snapshots
FOR SELECT TO authenticated USING (private.is_workspace_member(workspace_id));
CREATE POLICY automation_executions_select_member ON public.automation_rule_executions
FOR SELECT TO authenticated USING (private.is_workspace_member(workspace_id));

REVOKE ALL ON public.ad_accounts, public.ad_insights_snapshots, public.automation_rule_executions
FROM anon, authenticated;
GRANT SELECT (id, workspace_id, platform, platform_ad_account_id, account_name,
  currency, account_status, token_expires_at, daily_spend_cap, is_active, created_at, updated_at)
ON public.ad_accounts TO authenticated;
GRANT SELECT ON public.ad_insights_snapshots, public.automation_rule_executions TO authenticated;
REVOKE SELECT (access_token_encrypted) ON public.ad_accounts FROM anon, authenticated;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
