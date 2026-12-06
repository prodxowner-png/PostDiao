
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO authenticated, service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

CREATE TYPE public.workspace_role AS ENUM ('owner','manager','marketer','viewer');
CREATE TYPE public.social_platform AS ENUM ('facebook','instagram','line','tiktok','x','youtube');
CREATE TYPE public.post_status AS ENUM ('draft','scheduled','processing','completed','partial_failed','failed');
CREATE TYPE public.target_status AS ENUM ('pending','publishing','published','failed');
CREATE TYPE public.ad_status AS ENUM ('draft','active','paused','completed','error');
CREATE TYPE public.rule_type AS ENUM ('auto_boost','stop_loss','out_of_stock_pause');
CREATE TYPE public.actor_type AS ENUM ('user','system');
GRANT USAGE ON TYPE public.workspace_role, public.social_platform, public.post_status,
  public.target_status, public.ad_status, public.rule_type, public.actor_type
TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$ BEGIN NEW.updated_at := pg_catalog.now(); RETURN NEW; END; $$;
REVOKE ALL ON FUNCTION public.handle_updated_at() FROM PUBLIC, anon, authenticated;

CREATE TABLE public.workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  plan_tier text NOT NULL DEFAULT 'free',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.workspace_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.workspace_role NOT NULL DEFAULT 'marketer',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id), UNIQUE (id, workspace_id)
);
CREATE TABLE public.social_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  platform public.social_platform NOT NULL,
  platform_account_id text NOT NULL,
  account_name text NOT NULL,
  avatar_url text,
  access_token_encrypted text NOT NULL,
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, platform, platform_account_id), UNIQUE (id, workspace_id)
);
CREATE TABLE public.posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  title text, caption text NOT NULL DEFAULT '',
  media_urls jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(media_urls) = 'array'),
  scheduled_at timestamptz,
  status public.post_status NOT NULL DEFAULT 'draft',
  idempotency_key text UNIQUE,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, workspace_id)
);
CREATE TABLE public.post_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  post_id uuid NOT NULL, social_account_id uuid NOT NULL,
  custom_caption text,
  custom_media_urls jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(custom_media_urls) = 'array'),
  status public.target_status NOT NULL DEFAULT 'pending',
  platform_post_id text, error_message text, published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (post_id, workspace_id) REFERENCES public.posts(id, workspace_id) ON DELETE CASCADE,
  FOREIGN KEY (social_account_id, workspace_id) REFERENCES public.social_accounts(id, workspace_id) ON DELETE CASCADE,
  UNIQUE (id, workspace_id)
);
CREATE TABLE public.ad_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  post_id uuid, campaign_name text NOT NULL, objective text, platform_campaign_id text,
  daily_budget numeric(12,2) NOT NULL DEFAULT 0 CHECK (daily_budget >= 0),
  currency text NOT NULL DEFAULT 'THB',
  status public.ad_status NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, workspace_id)
);
CREATE TABLE public.automation_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL, rule_type public.rule_type NOT NULL,
  conditions jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(conditions) = 'object'),
  action jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(action) = 'object'),
  is_active boolean NOT NULL DEFAULT true, last_triggered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, workspace_id)
);
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_type public.actor_type NOT NULL, action text NOT NULL, entity_type text NOT NULL,
  entity_id uuid, summary text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX workspace_members_user_workspace_idx ON public.workspace_members(user_id, workspace_id);
CREATE INDEX social_accounts_workspace_idx ON public.social_accounts(workspace_id);
CREATE INDEX posts_workspace_created_idx ON public.posts(workspace_id, created_at DESC);
CREATE INDEX posts_workspace_status_schedule_idx ON public.posts(workspace_id, status, scheduled_at);
CREATE INDEX post_targets_workspace_status_idx ON public.post_targets(workspace_id, status);
CREATE INDEX post_targets_post_idx ON public.post_targets(post_id);
CREATE INDEX ad_campaigns_workspace_status_idx ON public.ad_campaigns(workspace_id, status);
CREATE INDEX automation_rules_workspace_active_idx ON public.automation_rules(workspace_id, is_active);
CREATE INDEX audit_logs_workspace_created_idx ON public.audit_logs(workspace_id, created_at DESC);

CREATE OR REPLACE FUNCTION private.is_workspace_member(p_workspace_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.workspace_members wm
    WHERE wm.workspace_id = p_workspace_id AND wm.user_id = (SELECT auth.uid()));
$$;
CREATE OR REPLACE FUNCTION private.has_workspace_role(
  p_workspace_id uuid, p_allowed_roles public.workspace_role[]
)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.workspace_members wm
    WHERE wm.workspace_id = p_workspace_id AND wm.user_id = (SELECT auth.uid())
      AND wm.role = ANY (p_allowed_roles));
$$;
GRANT EXECUTE ON FUNCTION private.is_workspace_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_workspace_role(uuid, public.workspace_role[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.create_workspace_owner()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.created_by IS NOT NULL THEN
    INSERT INTO public.workspace_members (workspace_id, user_id, role)
    VALUES (NEW.id, NEW.created_by, 'owner')
    ON CONFLICT (workspace_id, user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.create_workspace_owner() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER on_workspace_created AFTER INSERT ON public.workspaces
FOR EACH ROW EXECUTE FUNCTION private.create_workspace_owner();

CREATE TRIGGER workspaces_updated_at BEFORE UPDATE ON public.workspaces FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER social_accounts_updated_at BEFORE UPDATE ON public.social_accounts FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER posts_updated_at BEFORE UPDATE ON public.posts FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER post_targets_updated_at BEFORE UPDATE ON public.post_targets FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER ad_campaigns_updated_at BEFORE UPDATE ON public.ad_campaigns FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
CREATE TRIGGER automation_rules_updated_at BEFORE UPDATE ON public.automation_rules FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE OR REPLACE FUNCTION private.prevent_audit_log_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$ BEGIN RAISE EXCEPTION 'audit_logs is append-only; UPDATE and DELETE are prohibited'; END; $$;
CREATE OR REPLACE FUNCTION private.prevent_audit_log_truncate()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$ BEGIN RAISE EXCEPTION 'audit_logs is append-only; TRUNCATE is prohibited'; END; $$;
REVOKE ALL ON FUNCTION private.prevent_audit_log_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.prevent_audit_log_truncate() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER audit_logs_no_update_delete BEFORE UPDATE OR DELETE ON public.audit_logs
FOR EACH ROW EXECUTE FUNCTION private.prevent_audit_log_mutation();
CREATE TRIGGER audit_logs_no_truncate BEFORE TRUNCATE ON public.audit_logs
FOR EACH STATEMENT EXECUTE FUNCTION private.prevent_audit_log_truncate();

ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY workspaces_select_member ON public.workspaces FOR SELECT TO authenticated USING (private.is_workspace_member(id));
CREATE POLICY workspaces_insert_self ON public.workspaces FOR INSERT TO authenticated WITH CHECK (created_by = (SELECT auth.uid()));
CREATE POLICY workspaces_update_managers ON public.workspaces FOR UPDATE TO authenticated
USING (private.has_workspace_role(id, ARRAY['owner','manager']::public.workspace_role[]))
WITH CHECK (private.has_workspace_role(id, ARRAY['owner','manager']::public.workspace_role[]));

CREATE POLICY workspace_members_select_member ON public.workspace_members FOR SELECT TO authenticated USING (private.is_workspace_member(workspace_id));
CREATE POLICY workspace_members_insert_managers ON public.workspace_members FOR INSERT TO authenticated
WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner','manager']::public.workspace_role[])
  AND (role IN ('marketer','viewer') OR private.has_workspace_role(workspace_id, ARRAY['owner']::public.workspace_role[])));
CREATE POLICY workspace_members_update_managers ON public.workspace_members FOR UPDATE TO authenticated
USING (private.has_workspace_role(workspace_id, ARRAY['owner']::public.workspace_role[])
  OR (role <> 'owner' AND private.has_workspace_role(workspace_id, ARRAY['manager']::public.workspace_role[])))
WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner']::public.workspace_role[])
  OR (role IN ('marketer','viewer') AND private.has_workspace_role(workspace_id, ARRAY['manager']::public.workspace_role[])));
CREATE POLICY workspace_members_delete_managers ON public.workspace_members FOR DELETE TO authenticated
USING (private.has_workspace_role(workspace_id, ARRAY['owner']::public.workspace_role[])
  OR (role <> 'owner' AND private.has_workspace_role(workspace_id, ARRAY['manager']::public.workspace_role[])));

CREATE POLICY social_accounts_select_member ON public.social_accounts FOR SELECT TO authenticated USING (private.is_workspace_member(workspace_id));
CREATE POLICY posts_select_member ON public.posts FOR SELECT TO authenticated USING (private.is_workspace_member(workspace_id));
CREATE POLICY posts_insert_editors ON public.posts FOR INSERT TO authenticated
WITH CHECK (created_by = (SELECT auth.uid())
  AND private.has_workspace_role(workspace_id, ARRAY['owner','manager','marketer']::public.workspace_role[]));
CREATE POLICY posts_update_editors ON public.posts FOR UPDATE TO authenticated
USING (private.has_workspace_role(workspace_id, ARRAY['owner','manager','marketer']::public.workspace_role[]))
WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner','manager','marketer']::public.workspace_role[]));

CREATE POLICY post_targets_select_member ON public.post_targets FOR SELECT TO authenticated USING (private.is_workspace_member(workspace_id));
CREATE POLICY post_targets_insert_editors ON public.post_targets FOR INSERT TO authenticated
WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner','manager','marketer']::public.workspace_role[]));
CREATE POLICY post_targets_update_editors ON public.post_targets FOR UPDATE TO authenticated
USING (private.has_workspace_role(workspace_id, ARRAY['owner','manager','marketer']::public.workspace_role[]))
WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner','manager','marketer']::public.workspace_role[]));

CREATE POLICY ad_campaigns_select_member ON public.ad_campaigns FOR SELECT TO authenticated USING (private.is_workspace_member(workspace_id));
CREATE POLICY automation_rules_select_member ON public.automation_rules FOR SELECT TO authenticated USING (private.is_workspace_member(workspace_id));
CREATE POLICY automation_rules_insert_managers ON public.automation_rules FOR INSERT TO authenticated
WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner','manager']::public.workspace_role[]));
CREATE POLICY automation_rules_update_managers ON public.automation_rules FOR UPDATE TO authenticated
USING (private.has_workspace_role(workspace_id, ARRAY['owner','manager']::public.workspace_role[]))
WITH CHECK (private.has_workspace_role(workspace_id, ARRAY['owner','manager']::public.workspace_role[]));
CREATE POLICY automation_rules_delete_managers ON public.automation_rules FOR DELETE TO authenticated
USING (private.has_workspace_role(workspace_id, ARRAY['owner','manager']::public.workspace_role[]));
CREATE POLICY audit_logs_select_member ON public.audit_logs FOR SELECT TO authenticated USING (private.is_workspace_member(workspace_id));

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
GRANT SELECT ON public.workspaces, public.workspace_members, public.posts, public.post_targets,
  public.ad_campaigns, public.automation_rules, public.audit_logs TO authenticated;
GRANT INSERT (name, created_by) ON public.workspaces TO authenticated;
GRANT UPDATE (name) ON public.workspaces TO authenticated;
GRANT INSERT (workspace_id, user_id, role) ON public.workspace_members TO authenticated;
GRANT UPDATE (role) ON public.workspace_members TO authenticated;
GRANT DELETE ON public.workspace_members TO authenticated;
GRANT INSERT (workspace_id, created_by, title, caption, media_urls, scheduled_at) ON public.posts TO authenticated;
GRANT UPDATE (title, caption, media_urls, scheduled_at) ON public.posts TO authenticated;
GRANT INSERT (workspace_id, post_id, social_account_id, custom_caption, custom_media_urls) ON public.post_targets TO authenticated;
GRANT UPDATE (custom_caption, custom_media_urls) ON public.post_targets TO authenticated;
GRANT SELECT (id, workspace_id, platform, platform_account_id, account_name, avatar_url,
  token_expires_at, is_active, created_at, updated_at) ON public.social_accounts TO authenticated;
REVOKE SELECT (access_token_encrypted, refresh_token_encrypted) ON public.social_accounts FROM anon, authenticated;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;

INSERT INTO storage.buckets (id, name, public) VALUES ('post-media','post-media',true)
ON CONFLICT (id) DO NOTHING;
CREATE POLICY post_media_authenticated_workspace_upload ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'post-media'
  AND CASE WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN private.is_workspace_member(((storage.foldername(name))[1])::uuid)
    ELSE false END);
