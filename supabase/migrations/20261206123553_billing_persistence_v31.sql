-- PostDiao v3.1 durable billing, private payment slips, OAuth state and safe ad launch.
-- Additive migration. Reuses existing UUID workspaces, workspace_members, ad_accounts,
-- ad_campaigns, automation_rule_executions and append-only audit_logs.
-- No legacy Firebase identifiers or duplicate token/audit tables.

CREATE TABLE public.plans (
  code text PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  name text NOT NULL,
  thai_name text NOT NULL,
  tagline text NOT NULL DEFAULT '',
  savings_badge text,
  billing_cycle text NOT NULL CHECK (billing_cycle IN ('trial','monthly','yearly','lifetime')),
  price_thb numeric(12,2) NOT NULL CHECK (price_thb >= 0),
  duration_days integer CHECK (duration_days IS NULL OR duration_days > 0),
  shops_limit integer NOT NULL CHECK (shops_limit > 0),
  ai_quota_limit integer NOT NULL CHECK (ai_quota_limit >= 0),
  bot_rules_limit integer NOT NULL CHECK (bot_rules_limit >= -1),
  features jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(features) = 'array'),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Preserve the current application prices; do not overwrite admin-edited plans on re-run.
INSERT INTO public.plans
  (code,name,thai_name,tagline,savings_badge,billing_cycle,price_thb,duration_days,
   shops_limit,ai_quota_limit,bot_rules_limit,features,sort_order)
VALUES
  ('trial','Free Trial','ทดลองใช้งานฟรี 7 วัน','เริ่มต้นใช้งานครบทุกฟีเจอร์หลักฟรี 7 วัน',NULL,
   'trial',0,7,1,15,2,
   '["เชื่อมต่อได้ 1 ร้านค้า (FB, IG, LINE OA)","สร้างแคปชัน Gemini AI ได้ 15 ครั้ง","กฎบอทอัตโนมัติสูงสุด 2 กฎ"]'::jsonb,0),
  ('starter_monthly','Starter','Starter รายเดือน','เหมาะสำหรับร้านค้าออนไลน์เดี่ยวที่ต้องการโพสต์ไวและคุมแอดง่าย',NULL,
   'monthly',390,30,1,60,2,
   '["ดูแลได้ 1 ร้านค้าครบทุกช่องทาง","โควตาแคปชัน Gemini AI 60 ครั้ง/เดือน","กฎบอท Auto-Boost & Stop-Loss 2 กฎ","ตั้งเวลาโพสต์ล่วงหน้าและดูสถิติแอดครบถ้วน"]'::jsonb,10),
  ('starter_yearly','Starter Yearly','Starter รายปี','ประหยัด 2 เดือนเต็ม คุ้มค่าสำหรับร้านค้าที่ขายประจำทุกวัน','ประหยัด 2 เดือน',
   'yearly',3900,365,1,60,2,
   '["ดูแลได้ 1 ร้านค้าครบทุกช่องทาง","โควตาแคปชัน Gemini AI 60 ครั้ง/เดือน","กฎบอท Auto-Boost & Stop-Loss 2 กฎ","เฉลี่ยเพียง ฿325/เดือน ตลอดทั้งปี"]'::jsonb,20),
  ('pro_monthly','Pro','Pro รายเดือน','สำหรับแบรนด์และทีมแอดมินที่ต้องการสเกลยอดขายเต็มกำลัง',NULL,
   'monthly',790,30,3,250,-1,
   '["ดูแลได้สูงสุด 3 ร้านค้าในบัญชีเดียว","โควตาแคปชัน Gemini AI 250 ครั้ง/เดือน","กฎบอทอัตโนมัติไม่จำกัดจำนวน","สิทธิ์วิเคราะห์ประสิทธิภาพโฆษณารายวันครบทุกแคมเปญ"]'::jsonb,30),
  ('pro_yearly','Pro Yearly','Pro รายปี','คุ้มที่สุดสำหรับทีมการตลาดและแบรนด์ที่รันโฆษณาต่อเนื่อง','ประหยัด 2 เดือน',
   'yearly',7900,365,3,250,-1,
   '["ดูแลได้สูงสุด 3 ร้านค้าในบัญชีเดียว","โควตาแคปชัน Gemini AI 250 ครั้ง/เดือน","กฎบอทอัตโนมัติไม่จำกัดจำนวน","เฉลี่ยเพียง ฿658/เดือน ประหยัด ฿1,580/ปี"]'::jsonb,40),
  ('founder_pass','Founder Pass','Founder Pass (ตลอดชีพ)','จ่ายครั้งเดียวจบ ใช้งานตลอดชีพ จำกัดเพียง 50 สิทธิ์แรกเท่านั้น','สิทธิ์ผู้ก่อตั้ง · จำกัด 50 ที่นั่ง',
   'lifetime',3990,NULL,1,100,3,
   '["จ่ายครั้งเดียว ฿3,990 ไม่มีค่าบริการรายเดือนตลอดชีพ","ดูแลได้ 1 ร้านค้าครบทุกช่องทางโซเชียลและยิงแอด","โควตาแคปชัน Gemini AI 100 ครั้ง/เดือน (รีเซ็ตทุกเดือน)","กฎบอท Auto-Boost & Stop-Loss สูงสุด 3 กฎ"]'::jsonb,50)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE public.workspace_subscriptions (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  plan_code text NOT NULL REFERENCES public.plans(code),
  status text NOT NULL CHECK (status IN ('trialing','active','expired')),
  expires_at timestamptz,
  ai_quota_limit integer NOT NULL CHECK (ai_quota_limit >= 0),
  ai_quota_used integer NOT NULL DEFAULT 0 CHECK (ai_quota_used >= 0 AND ai_quota_used <= ai_quota_limit),
  quota_reset_at timestamptz NOT NULL,
  bot_rules_limit integer NOT NULL CHECK (bot_rules_limit >= -1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspace_subscriptions_plan_status_idx
  ON public.workspace_subscriptions(plan_code,status);

CREATE TABLE public.founder_pass_meta (
  id text PRIMARY KEY CHECK (id = 'founder_pass'),
  approved_seats integer NOT NULL DEFAULT 0 CHECK (approved_seats >= 0),
  max_seats integer NOT NULL DEFAULT 50 CHECK (max_seats = 50),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (approved_seats <= max_seats)
);
INSERT INTO public.founder_pass_meta(id,approved_seats,max_seats)
VALUES ('founder_pass',12,50)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE public.payment_slips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE RESTRICT,
  submitted_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  plan_code text NOT NULL REFERENCES public.plans(code),
  amount_thb numeric(12,2) NOT NULL CHECK (amount_thb > 0),
  slip_object_path text NOT NULL UNIQUE,
  transfer_ref text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  rejection_reason text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (slip_object_path ~ ('^' || workspace_id::text || '/[A-Za-z0-9][A-Za-z0-9._-]*$')),
  CHECK (transfer_ref IS NULL OR char_length(transfer_ref) BETWEEN 3 AND 160)
);
CREATE UNIQUE INDEX payment_slips_transfer_ref_unique
  ON public.payment_slips(transfer_ref) WHERE transfer_ref IS NOT NULL;
CREATE INDEX payment_slips_workspace_created_idx
  ON public.payment_slips(workspace_id,created_at DESC);
CREATE INDEX payment_slips_status_created_idx
  ON public.payment_slips(status,created_at DESC);

CREATE TABLE public.oauth_states (
  state_hash text PRIMARY KEY CHECK (state_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oauth_states_expires_at_idx ON public.oauth_states(expires_at);

-- New workspaces receive a trial subscription without trusting client-supplied plan data.
CREATE OR REPLACE FUNCTION private.create_workspace_subscription()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_plan public.plans;
BEGIN
  SELECT * INTO v_plan FROM public.plans WHERE code='trial' AND is_active=true;
  IF NOT FOUND THEN RAISE EXCEPTION 'active trial plan is required'; END IF;
  INSERT INTO public.workspace_subscriptions
    (workspace_id,plan_code,status,expires_at,ai_quota_limit,ai_quota_used,quota_reset_at,bot_rules_limit)
  VALUES
    (NEW.id,v_plan.code,'trialing',now()+make_interval(days=>v_plan.duration_days),
     v_plan.ai_quota_limit,0,now()+interval '30 days',v_plan.bot_rules_limit)
  ON CONFLICT (workspace_id) DO NOTHING;
  UPDATE public.workspaces SET plan_tier='trial' WHERE id=NEW.id;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.create_workspace_subscription() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER workspaces_create_subscription AFTER INSERT ON public.workspaces
FOR EACH ROW EXECUTE FUNCTION private.create_workspace_subscription();
CREATE TRIGGER workspace_subscriptions_updated_at BEFORE UPDATE ON public.workspace_subscriptions
FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Explicit grants are required for new public tables. No client writes to billing records.
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_slips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.founder_pass_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oauth_states ENABLE ROW LEVEL SECURITY;

CREATE POLICY plans_read_active ON public.plans
FOR SELECT TO authenticated USING (is_active=true);
CREATE POLICY workspace_subscriptions_read_member ON public.workspace_subscriptions
FOR SELECT TO authenticated USING (private.is_workspace_member(workspace_id));
CREATE POLICY payment_slips_read_member ON public.payment_slips
FOR SELECT TO authenticated USING (private.is_workspace_member(workspace_id));

REVOKE ALL ON public.plans,public.workspace_subscriptions,public.payment_slips,
  public.founder_pass_meta,public.oauth_states FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.plans TO authenticated;
GRANT SELECT ON public.workspace_subscriptions,public.payment_slips TO authenticated;
-- Server-role reads are allowed, but all billing writes remain inside SECURITY DEFINER RPCs.
GRANT SELECT ON public.plans,public.workspace_subscriptions,
  public.payment_slips,public.founder_pass_meta TO service_role;
-- OAuth state is created by the trusted server; consumption/deletion is RPC-only.
GRANT INSERT ON public.oauth_states TO service_role;

-- Private bucket: receipts are never public and users cannot delete a linked slip image.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('payment-slips','payment-slips',false,5242880,ARRAY['image/jpeg','image/png','image/webp']::text[])
ON CONFLICT (id) DO UPDATE SET
  public=false,file_size_limit=EXCLUDED.file_size_limit,allowed_mime_types=EXCLUDED.allowed_mime_types;

CREATE POLICY payment_slips_storage_upload_workspace_managers
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id='payment-slips'
  AND CASE WHEN split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN private.has_workspace_role(split_part(name,'/',1)::uuid,ARRAY['owner','manager']::public.workspace_role[])
    ELSE false END
);
CREATE POLICY payment_slips_storage_read_workspace_members
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id='payment-slips'
  AND CASE WHEN split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN private.is_workspace_member(split_part(name,'/',1)::uuid)
    ELSE false END
);
CREATE POLICY payment_slips_storage_delete_unlinked_owner_files
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id='payment-slips'
  AND owner_id=(SELECT auth.uid())::text
  AND CASE WHEN split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN private.has_workspace_role(split_part(name,'/',1)::uuid,ARRAY['owner','manager']::public.workspace_role[])
    ELSE false END
  AND NOT EXISTS (SELECT 1 FROM public.payment_slips ps WHERE ps.slip_object_path=name)
);

-- Authenticated users can create their own trial subscription on an existing workspace.
CREATE OR REPLACE FUNCTION public.get_or_create_workspace_subscription(p_workspace_id uuid)
RETURNS public.workspace_subscriptions
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_plan public.plans; v_subscription public.workspace_subscriptions;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_workspace_member(p_workspace_id) THEN
    RAISE EXCEPTION 'workspace access denied' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_plan FROM public.plans WHERE code='trial' AND is_active=true;
  IF NOT FOUND THEN RAISE EXCEPTION 'active trial plan is not configured'; END IF;
  INSERT INTO public.workspace_subscriptions
    (workspace_id,plan_code,status,expires_at,ai_quota_limit,ai_quota_used,quota_reset_at,bot_rules_limit)
  VALUES
    (p_workspace_id,v_plan.code,'trialing',now()+make_interval(days=>v_plan.duration_days),
     v_plan.ai_quota_limit,0,now()+interval '30 days',v_plan.bot_rules_limit)
  ON CONFLICT (workspace_id) DO NOTHING;
  SELECT * INTO v_subscription FROM public.workspace_subscriptions WHERE workspace_id=p_workspace_id;
  RETURN v_subscription;
END;
$$;
REVOKE ALL ON FUNCTION public.get_or_create_workspace_subscription(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_or_create_workspace_subscription(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.increment_workspace_ai_quota(p_workspace_id uuid)
RETURNS public.workspace_subscriptions
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_role text := COALESCE(auth.jwt()->>'role', NULLIF(current_setting('role',true),'none'), '');
  v_plan public.plans;
  v_subscription public.workspace_subscriptions;
BEGIN
  IF v_role <> 'service_role' AND (auth.uid() IS NULL OR NOT private.is_workspace_member(p_workspace_id)) THEN
    RAISE EXCEPTION 'workspace access denied' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_plan FROM public.plans WHERE code='trial' AND is_active=true;
  IF NOT FOUND THEN RAISE EXCEPTION 'active trial plan is not configured'; END IF;
  INSERT INTO public.workspace_subscriptions
    (workspace_id,plan_code,status,expires_at,ai_quota_limit,ai_quota_used,quota_reset_at,bot_rules_limit)
  VALUES
    (p_workspace_id,v_plan.code,'trialing',now()+make_interval(days=>v_plan.duration_days),
     v_plan.ai_quota_limit,0,now()+interval '30 days',v_plan.bot_rules_limit)
  ON CONFLICT (workspace_id) DO NOTHING;
  SELECT * INTO v_subscription FROM public.workspace_subscriptions
  WHERE workspace_id=p_workspace_id FOR UPDATE;
  IF v_subscription.quota_reset_at <= now() THEN
    UPDATE public.workspace_subscriptions
    SET ai_quota_used=0,quota_reset_at=now()+interval '30 days'
    WHERE workspace_id=p_workspace_id RETURNING * INTO v_subscription;
  END IF;
  IF v_subscription.ai_quota_used >= v_subscription.ai_quota_limit THEN
    RAISE EXCEPTION 'ai_quota_exceeded' USING ERRCODE='P0001';
  END IF;
  UPDATE public.workspace_subscriptions SET ai_quota_used=ai_quota_used+1
  WHERE workspace_id=p_workspace_id RETURNING * INTO v_subscription;
  RETURN v_subscription;
END;
$$;
REVOKE ALL ON FUNCTION public.increment_workspace_ai_quota(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.increment_workspace_ai_quota(uuid) TO authenticated,service_role;

-- Amount is read from the canonical plan row; the client cannot choose the amount.
CREATE OR REPLACE FUNCTION public.submit_payment_slip(
  p_workspace_id uuid,p_plan_code text,p_slip_object_path text,
  p_transfer_ref text DEFAULT NULL,p_note text DEFAULT ''
)
RETURNS public.payment_slips
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_plan public.plans; v_slip public.payment_slips;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_workspace_role(
    p_workspace_id,ARRAY['owner','manager']::public.workspace_role[]
  ) THEN RAISE EXCEPTION 'workspace billing permission denied' USING ERRCODE='42501'; END IF;
  IF p_slip_object_path IS NULL OR p_slip_object_path !~
    ('^'||p_workspace_id::text||'/[A-Za-z0-9][A-Za-z0-9._-]*$') THEN
    RAISE EXCEPTION 'invalid private payment slip object path' USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM storage.objects o
    WHERE o.bucket_id='payment-slips' AND o.name=p_slip_object_path
      AND o.owner_id=auth.uid()::text
  ) THEN RAISE EXCEPTION 'payment slip file must be uploaded by the submitting user' USING ERRCODE='42501'; END IF;
  IF p_transfer_ref IS NOT NULL AND char_length(btrim(p_transfer_ref)) NOT BETWEEN 3 AND 160 THEN
    RAISE EXCEPTION 'invalid transfer reference' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_plan FROM public.plans
  WHERE code=p_plan_code AND is_active=true AND price_thb>0;
  IF NOT FOUND THEN RAISE EXCEPTION 'plan is unavailable for payment' USING ERRCODE='22023'; END IF;
  INSERT INTO public.payment_slips
    (workspace_id,submitted_by,plan_code,amount_thb,slip_object_path,transfer_ref,note)
  VALUES
    (p_workspace_id,auth.uid(),v_plan.code,v_plan.price_thb,p_slip_object_path,
     NULLIF(btrim(p_transfer_ref),''),left(btrim(COALESCE(p_note,'')),500))
  RETURNING * INTO v_slip;
  RETURN v_slip;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_payment_slip(uuid,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.submit_payment_slip(uuid,text,text,text,text) TO authenticated;

-- Review is callable only with the server-role key after the API verifies the admin user.
-- The row lock, founder-seat counter, subscription update and append-only audit insert commit together.
CREATE OR REPLACE FUNCTION public.review_payment_slip(
  p_slip_id uuid,p_action text,p_reviewer_id uuid,p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_role text := COALESCE(auth.jwt()->>'role', NULLIF(current_setting('role',true),'none'), '');
  v_slip public.payment_slips;
  v_plan public.plans;
  v_trial_plan public.plans;
  v_subscription public.workspace_subscriptions;
  v_founder public.founder_pass_meta;
  v_base timestamptz;
  v_next_expires_at timestamptz;
BEGIN
  IF v_role <> 'service_role' THEN RAISE EXCEPTION 'service role required' USING ERRCODE='42501'; END IF;
  IF p_reviewer_id IS NULL OR p_action IS NULL OR p_action NOT IN ('approve','reject') THEN
    RAISE EXCEPTION 'invalid payment review request' USING ERRCODE='22023';
  END IF;
  IF p_action='reject' AND char_length(btrim(COALESCE(p_reason,'')))=0 THEN
    RAISE EXCEPTION 'a rejection reason is required' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_slip FROM public.payment_slips WHERE id=p_slip_id FOR UPDATE;
  IF NOT FOUND OR v_slip.status<>'pending' THEN
    RAISE EXCEPTION 'payment slip not found or already reviewed' USING ERRCODE='P0001';
  END IF;

  IF p_action='reject' THEN
    UPDATE public.payment_slips SET status='rejected',rejection_reason=left(btrim(p_reason),500),
      reviewed_by=p_reviewer_id,reviewed_at=now()
    WHERE id=p_slip_id RETURNING * INTO v_slip;
    INSERT INTO public.audit_logs
      (workspace_id,actor_id,actor_type,action,entity_type,entity_id,summary,metadata)
    VALUES
      (v_slip.workspace_id,p_reviewer_id,'user','billing.payment_slip.rejected',
       'payment_slip',v_slip.id,'Payment slip rejected',
       jsonb_build_object('plan_code',v_slip.plan_code,'amount_thb',v_slip.amount_thb,'reason',v_slip.rejection_reason));
    RETURN jsonb_build_object('slip',to_jsonb(v_slip),'subscription',NULL,
      'founder_pass',(SELECT to_jsonb(fp) FROM public.founder_pass_meta fp WHERE fp.id='founder_pass'));
  END IF;

  SELECT * INTO v_plan FROM public.plans WHERE code=v_slip.plan_code AND is_active=true;
  IF NOT FOUND THEN RAISE EXCEPTION 'payment plan is no longer active' USING ERRCODE='P0001'; END IF;
  SELECT * INTO v_subscription FROM public.workspace_subscriptions
  WHERE workspace_id=v_slip.workspace_id FOR UPDATE;
  IF NOT FOUND THEN
    SELECT * INTO v_trial_plan FROM public.plans WHERE code='trial' AND is_active=true;
    IF NOT FOUND THEN RAISE EXCEPTION 'active trial plan is not configured'; END IF;
    INSERT INTO public.workspace_subscriptions
      (workspace_id,plan_code,status,expires_at,ai_quota_limit,ai_quota_used,quota_reset_at,bot_rules_limit)
    VALUES
      (v_slip.workspace_id,'trial','trialing',now()+make_interval(days=>v_trial_plan.duration_days),
       v_trial_plan.ai_quota_limit,0,now()+interval '30 days',v_trial_plan.bot_rules_limit)
    ON CONFLICT (workspace_id) DO NOTHING;
    SELECT * INTO v_subscription FROM public.workspace_subscriptions
    WHERE workspace_id=v_slip.workspace_id FOR UPDATE;
  END IF;

  IF v_slip.plan_code='founder_pass' THEN
    IF v_subscription.plan_code='founder_pass' THEN
      RAISE EXCEPTION 'workspace already has Founder Pass' USING ERRCODE='P0001';
    END IF;
    SELECT * INTO v_founder FROM public.founder_pass_meta WHERE id='founder_pass' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Founder Pass counter is not configured'; END IF;
    IF v_founder.approved_seats>=v_founder.max_seats THEN
      RAISE EXCEPTION 'founder_pass_sold_out' USING ERRCODE='P0001';
    END IF;
    UPDATE public.founder_pass_meta SET approved_seats=approved_seats+1,updated_at=now()
    WHERE id='founder_pass' RETURNING * INTO v_founder;
    v_next_expires_at:=NULL;
  ELSE
    IF v_plan.duration_days IS NULL THEN RAISE EXCEPTION 'paid plan duration is not configured'; END IF;
    v_base:=CASE WHEN v_subscription.status='active' AND v_subscription.plan_code<>'trial'
      AND v_subscription.expires_at>now() THEN v_subscription.expires_at ELSE now() END;
    v_next_expires_at:=v_base+make_interval(days=>v_plan.duration_days);
  END IF;

  UPDATE public.workspace_subscriptions
  SET plan_code=v_plan.code,status='active',expires_at=v_next_expires_at,
      ai_quota_limit=v_plan.ai_quota_limit,ai_quota_used=0,
      quota_reset_at=now()+interval '30 days',bot_rules_limit=v_plan.bot_rules_limit,updated_at=now()
  WHERE workspace_id=v_slip.workspace_id RETURNING * INTO v_subscription;
  UPDATE public.workspaces SET plan_tier=v_plan.code WHERE id=v_slip.workspace_id;
  UPDATE public.payment_slips SET status='approved',reviewed_by=p_reviewer_id,
    reviewed_at=now(),rejection_reason=NULL
  WHERE id=p_slip_id RETURNING * INTO v_slip;

  INSERT INTO public.audit_logs
    (workspace_id,actor_id,actor_type,action,entity_type,entity_id,summary,metadata)
  VALUES
    (v_slip.workspace_id,p_reviewer_id,'user','billing.payment_slip.approved',
     'payment_slip',v_slip.id,'Payment slip approved',
     jsonb_build_object('plan_code',v_slip.plan_code,'amount_thb',v_slip.amount_thb,'transfer_ref',v_slip.transfer_ref));
  RETURN jsonb_build_object('slip',to_jsonb(v_slip),'subscription',to_jsonb(v_subscription),
    'founder_pass',to_jsonb(v_founder));
END;
$$;
REVOKE ALL ON FUNCTION public.review_payment_slip(uuid,text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.review_payment_slip(uuid,text,uuid,text) TO service_role;

-- OAuth state is stored hashed and consumed exactly once by a trusted server.
CREATE OR REPLACE FUNCTION public.consume_oauth_state(p_state_hash text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_role text:=COALESCE(auth.jwt()->>'role', NULLIF(current_setting('role',true),'none'), ''); v_state public.oauth_states;
BEGIN
  IF v_role<>'service_role' THEN RAISE EXCEPTION 'service role required' USING ERRCODE='42501'; END IF;
  DELETE FROM public.oauth_states WHERE expires_at<=now();
  DELETE FROM public.oauth_states WHERE state_hash=p_state_hash RETURNING * INTO v_state;
  IF NOT FOUND OR v_state.expires_at<=now() THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('user_id',v_state.user_id,'workspace_id',v_state.workspace_id,'expires_at',v_state.expires_at);
END;
$$;
REVOKE ALL ON FUNCTION public.consume_oauth_state(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.consume_oauth_state(text) TO service_role;

-- Ad budget is reserved under an ad-account row lock; cap is read from the database, never the client.
ALTER TABLE public.ad_campaigns
  ADD COLUMN created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN launch_error text,
  ADD COLUMN launch_reservation_expires_at timestamptz;

CREATE OR REPLACE FUNCTION public.reserve_ad_campaign(
  p_workspace_id uuid,p_ad_account_id uuid,p_campaign_name text,p_objective text,
  p_daily_budget numeric,p_idempotency_key text,p_actor_id uuid DEFAULT NULL,
  p_post_id uuid DEFAULT NULL,p_preset_key text DEFAULT NULL,
  p_start_time timestamptz DEFAULT NULL,p_end_time timestamptz DEFAULT NULL,
  p_triggered_by_rule_id uuid DEFAULT NULL
)
RETURNS public.ad_campaigns
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_role text:=COALESCE(auth.jwt()->>'role', NULLIF(current_setting('role',true),'none'), '');
  v_account public.ad_accounts;
  v_existing public.ad_campaigns;
  v_campaign public.ad_campaigns;
  v_active_budget numeric(12,2);
BEGIN
  IF v_role<>'service_role' THEN RAISE EXCEPTION 'service role required' USING ERRCODE='42501'; END IF;
  IF p_daily_budget IS NULL OR p_daily_budget<50 OR p_idempotency_key IS NULL
     OR char_length(btrim(p_idempotency_key)) NOT BETWEEN 1 AND 200
     OR p_campaign_name IS NULL OR char_length(btrim(p_campaign_name)) NOT BETWEEN 2 AND 160 THEN
    RAISE EXCEPTION 'invalid ad campaign reservation' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_account FROM public.ad_accounts
  WHERE id=p_ad_account_id AND workspace_id=p_workspace_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ad account not found in workspace' USING ERRCODE='42501'; END IF;
  IF NOT v_account.is_active OR v_account.account_status<>1 THEN
    RAISE EXCEPTION 'ad_account_not_active' USING ERRCODE='P0001';
  END IF;

  IF p_actor_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.workspace_members
    WHERE workspace_id=p_workspace_id AND user_id=p_actor_id
      AND role IN ('owner','manager','marketer')
  ) THEN RAISE EXCEPTION 'campaign actor lacks ad-launch permission in workspace' USING ERRCODE='42501'; END IF;

  WITH expired AS (
    UPDATE public.ad_campaigns
    SET status='error', launch_error='reservation_expired',
        launch_reservation_expires_at=NULL, updated_at=now()
    WHERE workspace_id=p_workspace_id AND ad_account_id=p_ad_account_id
      AND status='draft' AND launch_reservation_expires_at IS NOT NULL
      AND launch_reservation_expires_at<=now()
    RETURNING id,created_by,daily_budget
  )
  INSERT INTO public.audit_logs
    (workspace_id,actor_id,actor_type,action,entity_type,entity_id,summary,metadata)
  SELECT p_workspace_id,expired.created_by,
    CASE WHEN expired.created_by IS NULL THEN 'system'::public.actor_type ELSE 'user'::public.actor_type END,
    'ads.campaign.reservation_expired','ad_campaign',expired.id,
    'Ad campaign budget reservation expired',
    jsonb_build_object('daily_budget',expired.daily_budget)
  FROM expired;

  SELECT * INTO v_existing FROM public.ad_campaigns
  WHERE idempotency_key=btrim(p_idempotency_key) FOR UPDATE;
  IF FOUND THEN
    IF v_existing.workspace_id<>p_workspace_id OR v_existing.ad_account_id<>p_ad_account_id THEN
      RAISE EXCEPTION 'idempotency key belongs to another tenant or ad account' USING ERRCODE='42501';
    END IF;
    RETURN v_existing;
  END IF;
  IF p_post_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.posts WHERE id=p_post_id AND workspace_id=p_workspace_id
  ) THEN RAISE EXCEPTION 'post does not belong to workspace' USING ERRCODE='42501'; END IF;
  IF p_triggered_by_rule_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.automation_rules
    WHERE id=p_triggered_by_rule_id AND workspace_id=p_workspace_id AND is_active=true
  ) THEN RAISE EXCEPTION 'automation rule is not active in workspace' USING ERRCODE='42501'; END IF;

  SELECT COALESCE(sum(daily_budget),0) INTO v_active_budget
  FROM public.ad_campaigns
  WHERE workspace_id=p_workspace_id AND ad_account_id=p_ad_account_id
    AND (status='active' OR (status='draft' AND
      (launch_reservation_expires_at IS NULL OR launch_reservation_expires_at>now())));
  IF v_active_budget+p_daily_budget>v_account.daily_spend_cap THEN
    RAISE EXCEPTION 'daily_spend_cap_exceeded: active %, requested %, cap %',
      v_active_budget,p_daily_budget,v_account.daily_spend_cap USING ERRCODE='P0001';
  END IF;

  INSERT INTO public.ad_campaigns
    (workspace_id,post_id,campaign_name,objective,daily_budget,currency,status,ad_account_id,
     preset_key,start_time,end_time,triggered_by_rule_id,idempotency_key,created_by,launch_reservation_expires_at)
  VALUES
    (p_workspace_id,p_post_id,btrim(p_campaign_name),p_objective,round(p_daily_budget,2),
     v_account.currency,'draft',p_ad_account_id,p_preset_key,p_start_time,p_end_time,
     p_triggered_by_rule_id,btrim(p_idempotency_key),p_actor_id,now()+interval '10 minutes')
  RETURNING * INTO v_campaign;
  INSERT INTO public.audit_logs
    (workspace_id,actor_id,actor_type,action,entity_type,entity_id,summary,metadata)
  VALUES
    (p_workspace_id,p_actor_id,CASE WHEN p_actor_id IS NULL THEN 'system'::public.actor_type ELSE 'user'::public.actor_type END,
     'ads.campaign.reserved','ad_campaign',v_campaign.id,'Ad campaign budget reserved',
     jsonb_build_object('ad_account_id',p_ad_account_id,'daily_budget',v_campaign.daily_budget,
       'daily_spend_cap',v_account.daily_spend_cap,'idempotency_key',v_campaign.idempotency_key));

  RETURN v_campaign;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_ad_campaign(uuid,uuid,text,text,numeric,text,uuid,uuid,text,timestamptz,timestamptz,uuid)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_ad_campaign(uuid,uuid,text,text,numeric,text,uuid,uuid,text,timestamptz,timestamptz,uuid)
TO service_role;

CREATE OR REPLACE FUNCTION public.finalize_ad_campaign_launch(
  p_workspace_id uuid,p_campaign_id uuid,p_status text,
  p_platform_campaign_id text DEFAULT NULL,p_platform_adset_id text DEFAULT NULL,
  p_platform_creative_id text DEFAULT NULL,p_platform_ad_id text DEFAULT NULL,
  p_start_time timestamptz DEFAULT NULL,p_end_time timestamptz DEFAULT NULL,p_error text DEFAULT NULL
)
RETURNS public.ad_campaigns
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_role text:=COALESCE(auth.jwt()->>'role', NULLIF(current_setting('role',true),'none'), '');
  v_campaign public.ad_campaigns;
  v_account public.ad_accounts;
  v_ad_account_id uuid;
  v_other_active_budget numeric(12,2);
BEGIN
  IF v_role<>'service_role' THEN RAISE EXCEPTION 'service role required' USING ERRCODE='42501'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('active','paused','error') THEN
    RAISE EXCEPTION 'invalid ad campaign final state' USING ERRCODE='22023';
  END IF;
  SELECT ad_account_id INTO v_ad_account_id FROM public.ad_campaigns
  WHERE id=p_campaign_id AND workspace_id=p_workspace_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'ad campaign not found in workspace' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_account FROM public.ad_accounts
  WHERE id=v_ad_account_id AND workspace_id=p_workspace_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ad account not found in workspace' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_campaign FROM public.ad_campaigns
  WHERE id=p_campaign_id AND workspace_id=p_workspace_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ad campaign not found in workspace' USING ERRCODE='42501'; END IF;
  IF v_campaign.status='draft' AND v_campaign.launch_reservation_expires_at IS NOT NULL
     AND v_campaign.launch_reservation_expires_at<=now() AND p_status<>'error' THEN
    RAISE EXCEPTION 'ad campaign reservation expired; create a new idempotency key' USING ERRCODE='P0001';
  END IF;

  IF p_status IN ('active','paused') AND (
    NULLIF(btrim(COALESCE(p_platform_campaign_id,'')),'') IS NULL OR
    NULLIF(btrim(COALESCE(p_platform_adset_id,'')),'') IS NULL OR
    NULLIF(btrim(COALESCE(p_platform_creative_id,'')),'') IS NULL OR
    NULLIF(btrim(COALESCE(p_platform_ad_id,'')),'') IS NULL
  ) THEN RAISE EXCEPTION 'all four Meta object IDs are required' USING ERRCODE='22023'; END IF;

  IF p_status='active' THEN
    SELECT COALESCE(sum(daily_budget),0) INTO v_other_active_budget
    FROM public.ad_campaigns
    WHERE workspace_id=p_workspace_id AND ad_account_id=v_campaign.ad_account_id
      AND (status='active' OR (status='draft' AND
        (launch_reservation_expires_at IS NULL OR launch_reservation_expires_at>now())))
      AND id<>p_campaign_id;
    IF v_other_active_budget+v_campaign.daily_budget>v_account.daily_spend_cap THEN
      RAISE EXCEPTION 'daily_spend_cap_exceeded at activation' USING ERRCODE='P0001';
    END IF;
  END IF;

  UPDATE public.ad_campaigns
  SET status=p_status::public.ad_status,
      platform_campaign_id=COALESCE(NULLIF(btrim(p_platform_campaign_id),''),platform_campaign_id),
      platform_adset_id=COALESCE(NULLIF(btrim(p_platform_adset_id),''),platform_adset_id),
      platform_creative_id=COALESCE(NULLIF(btrim(p_platform_creative_id),''),platform_creative_id),
      platform_ad_id=COALESCE(NULLIF(btrim(p_platform_ad_id),''),platform_ad_id),
      start_time=COALESCE(p_start_time,start_time),
      end_time=COALESCE(p_end_time,end_time),
      launch_error=CASE WHEN p_status='error' THEN left(COALESCE(p_error,'launch_failed'),1000) ELSE NULL END,
      launch_reservation_expires_at=NULL,
      updated_at=now()
  WHERE id=p_campaign_id AND workspace_id=p_workspace_id RETURNING * INTO v_campaign;

  INSERT INTO public.audit_logs
    (workspace_id,actor_id,actor_type,action,entity_type,entity_id,summary,metadata)
  VALUES
    (p_workspace_id,v_campaign.created_by,
     CASE WHEN v_campaign.created_by IS NULL THEN 'system'::public.actor_type ELSE 'user'::public.actor_type END,
     'ads.campaign.launch_'||p_status,'ad_campaign',v_campaign.id,'Ad campaign launch state changed',
     jsonb_build_object('daily_budget',v_campaign.daily_budget,'ad_account_id',v_campaign.ad_account_id,
       'status',p_status,'launch_error',v_campaign.launch_error));
  RETURN v_campaign;
END;
$$;
REVOKE ALL ON FUNCTION public.finalize_ad_campaign_launch(uuid,uuid,text,text,text,text,text,timestamptz,timestamptz,text)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_ad_campaign_launch(uuid,uuid,text,text,text,text,text,timestamptz,timestamptz,text)
TO service_role;

-- Existing UNIQUE(rule_id,target_entity_id) provides durable Auto-Boost deduplication.
-- Workers must reserve that key before calling Meta and update the row after execution.
