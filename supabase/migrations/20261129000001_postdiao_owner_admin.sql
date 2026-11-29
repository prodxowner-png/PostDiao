-- =============================================================================
-- POSTDIAO OWNER ADMIN & FULL-STACK UPGRADE (100% IDEMPOTENT MIGRATION)
-- Covers: profiles, plans, payment_slips, promo_codes, post_jobs,
--         ai_prompt_templates, system_settings, system_secrets, admin_audit_logs,
--         atomic approve_payment_slip RPC, claim_initial_owner_admin RPC,
--         strict RLS policies on all 9 tables, and idempotent seed data.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 0. Shared updated_at trigger helper
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 1. PROFILES TABLE
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  full_name text,
  avatar_url text,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('owner_admin', 'support', 'user')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted')),
  plan_code text NOT NULL DEFAULT 'free',
  is_founder boolean NOT NULL DEFAULT false,
  founder_seat_number integer UNIQUE,
  ai_credits integer NOT NULL DEFAULT 10,
  monthly_post_quota integer NOT NULL DEFAULT 15,
  subscription_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS full_name text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS plan_code text NOT NULL DEFAULT 'free';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_founder boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS founder_seat_number integer;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS ai_credits integer NOT NULL DEFAULT 10;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS monthly_post_quota integer NOT NULL DEFAULT 15;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS subscription_expires_at timestamptz;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Auto-create profile on auth.users signup
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(COALESCE(NEW.email, 'User'), '@', 1)),
    NEW.raw_user_meta_data->>'avatar_url',
    CASE
      WHEN lower(COALESCE(NEW.email, '')) = 'b.b.thodsawat@gmail.com' THEN 'owner_admin'
      ELSE 'user'
    END
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Security Definer helper to check owner_admin without RLS recursion
CREATE OR REPLACE FUNCTION public.is_owner_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'owner_admin'
      AND status = 'active'
  );
$$;

-- 2. PLANS TABLE
CREATE TABLE IF NOT EXISTS public.plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  description text DEFAULT '',
  price_thb numeric(10,2) NOT NULL DEFAULT 0,
  billing_cycle text NOT NULL CHECK (billing_cycle IN ('free', 'monthly', 'annual', 'lifetime')),
  max_social_accounts integer NOT NULL DEFAULT 3,
  monthly_post_limit integer NOT NULL DEFAULT 15,
  monthly_ai_credits integer NOT NULL DEFAULT 10,
  max_seats integer,
  seats_claimed integer NOT NULL DEFAULT 0,
  features jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_plans_updated_at ON public.plans;
CREATE TRIGGER trg_plans_updated_at
  BEFORE UPDATE ON public.plans
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- 3. PAYMENT SLIPS TABLE
CREATE TABLE IF NOT EXISTS public.payment_slips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  plan_code text REFERENCES public.plans(code),
  promo_code text,
  amount_thb numeric(10,2) NOT NULL DEFAULT 0,
  slip_image_url text NOT NULL,
  transfer_ref text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reject_reason text,
  reviewed_by uuid REFERENCES public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_payment_slips_updated_at ON public.payment_slips;
CREATE TRIGGER trg_payment_slips_updated_at
  BEFORE UPDATE ON public.payment_slips
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- 4. PROMO CODES TABLE
CREATE TABLE IF NOT EXISTS public.promo_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  discount_type text NOT NULL CHECK (discount_type IN ('percent', 'fixed_thb')),
  discount_value numeric(10,2) NOT NULL DEFAULT 0,
  max_uses integer,
  used_count integer NOT NULL DEFAULT 0,
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_promo_codes_updated_at ON public.promo_codes;
CREATE TRIGGER trg_promo_codes_updated_at
  BEFORE UPDATE ON public.promo_codes
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- 5. POST JOBS TABLE
CREATE TABLE IF NOT EXISTS public.post_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  platform text NOT NULL,
  caption text NOT NULL DEFAULT '',
  media_urls jsonb NOT NULL DEFAULT '[]'::jsonb,
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'processing', 'completed', 'failed', 'cancelled')),
  inngest_run_id text,
  error_message text,
  retry_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_post_jobs_updated_at ON public.post_jobs;
CREATE TRIGGER trg_post_jobs_updated_at
  BEFORE UPDATE ON public.post_jobs
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- 6. AI PROMPT TEMPLATES TABLE
CREATE TABLE IF NOT EXISTS public.ai_prompt_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL DEFAULT 'general',
  tone text NOT NULL DEFAULT 'friendly',
  system_prompt text NOT NULL,
  model_primary text NOT NULL DEFAULT 'gemini-4-hydrogen',
  model_fallback text NOT NULL DEFAULT 'gemini-3.1-flash-lite',
  max_tokens integer NOT NULL DEFAULT 600,
  temperature numeric(3,2) NOT NULL DEFAULT 0.70,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_ai_prompt_templates_updated_at ON public.ai_prompt_templates;
CREATE TRIGGER trg_ai_prompt_templates_updated_at
  BEFORE UPDATE ON public.ai_prompt_templates
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- 7. SYSTEM SETTINGS TABLE
CREATE TABLE IF NOT EXISTS public.system_settings (
  key text PRIMARY KEY,
  group_name text NOT NULL DEFAULT 'general',
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  description text DEFAULT '',
  is_public boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 8. SYSTEM SECRETS TABLE (AES-256-GCM Encrypted Environment Vault)
CREATE TABLE IF NOT EXISTS public.system_secrets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_name text UNIQUE NOT NULL,
  label text NOT NULL,
  group_name text NOT NULL DEFAULT 'general',
  description text DEFAULT '',
  encrypted_value text,
  iv text,
  auth_tag text,
  masked_value text,
  is_configured boolean NOT NULL DEFAULT false,
  is_required boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  last_tested_at timestamptz,
  last_test_status text NOT NULL DEFAULT 'untested' CHECK (last_test_status IN ('ok', 'error', 'untested')),
  updated_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_system_secrets_updated_at ON public.system_secrets;
CREATE TRIGGER trg_system_secrets_updated_at
  BEFORE UPDATE ON public.system_secrets
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- 9. ADMIN AUDIT LOGS TABLE (Append-Only Immutable Log)
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid REFERENCES public.profiles(id),
  action text NOT NULL,
  target_table text NOT NULL,
  target_id text,
  before_data jsonb,
  after_data jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 10. SECURE FIRST-OWNER BOOTSTRAP RPC
CREATE OR REPLACE FUNCTION public.claim_initial_owner_admin()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_owner_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'กรุณาเข้าสู่ระบบก่อนยืนยันสิทธิ์ Owner Admin';
  END IF;

  SELECT email INTO v_email FROM public.profiles WHERE id = v_uid;
  SELECT count(*) INTO v_owner_count FROM public.profiles WHERE role = 'owner_admin' AND status = 'active';

  IF v_owner_count > 0 AND lower(COALESCE(v_email, '')) <> 'b.b.thodsawat@gmail.com' THEN
    RAISE EXCEPTION 'มีบัญชี Owner Admin ในระบบแล้ว ไม่สามารถเคลมสิทธิ์ซ้ำได้';
  END IF;

  UPDATE public.profiles
  SET role = 'owner_admin',
      status = 'active',
      updated_at = now()
  WHERE id = v_uid;

  INSERT INTO public.admin_audit_logs (admin_id, action, target_table, target_id, after_data, metadata)
  VALUES (
    v_uid,
    'BOOTSTRAP_OWNER',
    'profiles',
    v_uid::text,
    jsonb_build_object('role', 'owner_admin', 'email', v_email),
    jsonb_build_object('source', 'claim_initial_owner_admin')
  );

  RETURN jsonb_build_object('ok', true, 'role', 'owner_admin', 'email', v_email);
END;
$$;

-- 11. ATOMIC APPROVE PAYMENT SLIP RPC
CREATE OR REPLACE FUNCTION public.approve_payment_slip(p_slip_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_slip public.payment_slips%ROWTYPE;
  v_plan public.plans%ROWTYPE;
  v_expires_at timestamptz;
  v_seat_num integer := NULL;
BEGIN
  IF NOT public.is_owner_admin() THEN
    RAISE EXCEPTION 'เฉพาะ Owner Admin เท่านั้นที่สามารถอนุมัติสลิปได้';
  END IF;

  SELECT * INTO v_slip
  FROM public.payment_slips
  WHERE id = p_slip_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบรายการสลิปที่ระบุ';
  END IF;

  IF v_slip.status <> 'pending' THEN
    RAISE EXCEPTION 'สลิปนี้ถูกตรวจสอบไปแล้ว';
  END IF;

  SELECT * INTO v_plan
  FROM public.plans
  WHERE code = v_slip.plan_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบข้อมูลแพ็กเกจ %', v_slip.plan_code;
  END IF;

  IF v_plan.max_seats IS NOT NULL AND v_plan.seats_claimed >= v_plan.max_seats THEN
    RAISE EXCEPTION 'สิทธิ์แพ็กเกจ % เต็มครบ % ที่นั่งแล้ว', v_plan.name, v_plan.max_seats;
  END IF;

  IF v_plan.max_seats IS NOT NULL THEN
    v_seat_num := v_plan.seats_claimed + 1;
    UPDATE public.plans
    SET seats_claimed = v_seat_num,
        updated_at = now()
    WHERE id = v_plan.id;
  END IF;

  IF v_plan.billing_cycle = 'monthly' THEN
    v_expires_at := now() + interval '30 days';
  ELSIF v_plan.billing_cycle = 'annual' THEN
    v_expires_at := now() + interval '365 days';
  ELSE
    v_expires_at := NULL;
  END IF;

  UPDATE public.payment_slips
  SET status = 'approved',
      reviewed_by = v_admin_id,
      reviewed_at = now(),
      updated_at = now()
  WHERE id = p_slip_id;

  UPDATE public.profiles
  SET plan_code = v_plan.code,
      is_founder = CASE WHEN v_plan.code = 'founder_pass' THEN true ELSE is_founder END,
      founder_seat_number = COALESCE(v_seat_num, founder_seat_number),
      ai_credits = v_plan.monthly_ai_credits,
      monthly_post_quota = v_plan.monthly_post_limit,
      subscription_expires_at = v_expires_at,
      updated_at = now()
  WHERE id = v_slip.user_id;

  INSERT INTO public.admin_audit_logs (admin_id, action, target_table, target_id, before_data, after_data)
  VALUES (
    v_admin_id,
    'APPROVE_SLIP',
    'payment_slips',
    p_slip_id::text,
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'approved', 'plan_code', v_plan.code, 'seat_number', v_seat_num)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'slip_id', p_slip_id,
    'plan_code', v_plan.code,
    'founder_seat_number', v_seat_num,
    'expires_at', v_expires_at
  );
END;
$$;

-- 12. STRICT RLS POLICIES ON ALL 9 TABLES
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_slips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_prompt_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles RLS
DROP POLICY IF EXISTS "profiles_owner_admin_all" ON public.profiles;
CREATE POLICY "profiles_owner_admin_all" ON public.profiles
  FOR ALL USING (public.is_owner_admin()) WITH CHECK (public.is_owner_admin());

DROP POLICY IF EXISTS "profiles_self_select" ON public.profiles;
CREATE POLICY "profiles_self_select" ON public.profiles
  FOR SELECT USING (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_self_safe_update" ON public.profiles;
CREATE POLICY "profiles_self_safe_update" ON public.profiles
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (
    auth.uid() = id
    AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid())
    AND status = (SELECT p.status FROM public.profiles p WHERE p.id = auth.uid())
    AND plan_code = (SELECT p.plan_code FROM public.profiles p WHERE p.id = auth.uid())
    AND is_founder = (SELECT p.is_founder FROM public.profiles p WHERE p.id = auth.uid())
    AND ai_credits = (SELECT p.ai_credits FROM public.profiles p WHERE p.id = auth.uid())
  );

-- Plans RLS
DROP POLICY IF EXISTS "plans_owner_admin_all" ON public.plans;
CREATE POLICY "plans_owner_admin_all" ON public.plans
  FOR ALL USING (public.is_owner_admin()) WITH CHECK (public.is_owner_admin());

DROP POLICY IF EXISTS "plans_public_active_read" ON public.plans;
CREATE POLICY "plans_public_active_read" ON public.plans
  FOR SELECT USING (is_active = true);

-- Payment Slips RLS
DROP POLICY IF EXISTS "payment_slips_owner_admin_all" ON public.payment_slips;
CREATE POLICY "payment_slips_owner_admin_all" ON public.payment_slips
  FOR ALL USING (public.is_owner_admin()) WITH CHECK (public.is_owner_admin());

DROP POLICY IF EXISTS "payment_slips_user_select" ON public.payment_slips;
CREATE POLICY "payment_slips_user_select" ON public.payment_slips
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "payment_slips_user_insert" ON public.payment_slips;
CREATE POLICY "payment_slips_user_insert" ON public.payment_slips
  FOR INSERT WITH CHECK (auth.uid() = user_id AND status = 'pending');

-- Promo Codes RLS
DROP POLICY IF EXISTS "promo_codes_owner_admin_all" ON public.promo_codes;
CREATE POLICY "promo_codes_owner_admin_all" ON public.promo_codes
  FOR ALL USING (public.is_owner_admin()) WITH CHECK (public.is_owner_admin());

DROP POLICY IF EXISTS "promo_codes_active_read" ON public.promo_codes;
CREATE POLICY "promo_codes_active_read" ON public.promo_codes
  FOR SELECT USING (is_active = true);

-- Post Jobs RLS
DROP POLICY IF EXISTS "post_jobs_owner_admin_all" ON public.post_jobs;
CREATE POLICY "post_jobs_owner_admin_all" ON public.post_jobs
  FOR ALL USING (public.is_owner_admin()) WITH CHECK (public.is_owner_admin());

DROP POLICY IF EXISTS "post_jobs_user_all" ON public.post_jobs;
CREATE POLICY "post_jobs_user_all" ON public.post_jobs
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- AI Prompt Templates RLS
DROP POLICY IF EXISTS "ai_prompts_owner_admin_all" ON public.ai_prompt_templates;
CREATE POLICY "ai_prompts_owner_admin_all" ON public.ai_prompt_templates
  FOR ALL USING (public.is_owner_admin()) WITH CHECK (public.is_owner_admin());

DROP POLICY IF EXISTS "ai_prompts_active_read" ON public.ai_prompt_templates;
CREATE POLICY "ai_prompts_active_read" ON public.ai_prompt_templates
  FOR SELECT USING (is_active = true);

-- System Settings RLS
DROP POLICY IF EXISTS "system_settings_owner_admin_all" ON public.system_settings;
CREATE POLICY "system_settings_owner_admin_all" ON public.system_settings
  FOR ALL USING (public.is_owner_admin()) WITH CHECK (public.is_owner_admin());

DROP POLICY IF EXISTS "system_settings_public_read" ON public.system_settings;
CREATE POLICY "system_settings_public_read" ON public.system_settings
  FOR SELECT USING (is_public = true);

-- System Secrets RLS (Strictly Owner Admin Only!)
DROP POLICY IF EXISTS "system_secrets_owner_admin_only" ON public.system_secrets;
CREATE POLICY "system_secrets_owner_admin_only" ON public.system_secrets
  FOR ALL USING (public.is_owner_admin()) WITH CHECK (public.is_owner_admin());

-- Admin Audit Logs RLS (Append-Only: Select & Insert Only, Never Update/Delete)
DROP POLICY IF EXISTS "audit_logs_owner_admin_select" ON public.admin_audit_logs;
CREATE POLICY "audit_logs_owner_admin_select" ON public.admin_audit_logs
  FOR SELECT USING (public.is_owner_admin());

DROP POLICY IF EXISTS "audit_logs_owner_admin_insert" ON public.admin_audit_logs;
CREATE POLICY "audit_logs_owner_admin_insert" ON public.admin_audit_logs
  FOR INSERT WITH CHECK (public.is_owner_admin());

-- 13. IDEMPOTENT SEED DATA
INSERT INTO public.plans (code, name, description, price_thb, billing_cycle, max_social_accounts, monthly_post_limit, monthly_ai_credits, max_seats, seats_claimed, features, is_active, sort_order)
VALUES
  ('free', 'ทดลองใช้งานฟรี (Free)', 'เริ่มต้นทดสอบโพสต์ครบ 3 ช่องทางและ Gemini AI', 0, 'free', 3, 15, 10, NULL, 0, '["เชื่อมได้ 3 ช่องทางโซเชียล", "โพสต์ได้ 15 ครั้ง/เดือน", "Gemini AI 10 ครั้ง/เดือน"]'::jsonb, true, 1),
  ('monthly', 'โปรรายเดือน (Monthly)', 'สำหรับร้านค้าออนไลน์ที่โพสต์และยิงแอดทุกวัน', 299, 'monthly', 5, 150, 100, NULL, 0, '["เชื่อมได้ 5 ช่องทางโซเชียล", "โพสต์ได้ 150 ครั้ง/เดือน", "Gemini AI 100 ครั้ง/เดือน", "บอทคุมงบ Stop-Loss อัตโนมัติ"]'::jsonb, true, 2),
  ('annual', 'โปรรายปี (Annual)', 'ประหยัดคุ้มค่า ดูแลร้านค้าต่อเนื่องตลอดปี', 2990, 'annual', 10, 2000, 1200, NULL, 0, '["เชื่อมได้ 10 ช่องทางโซเชียล", "โพสต์ไม่จำกัด (2,000/เดือน)", "Gemini AI 1,200 ครั้ง/ปี", "บอท Auto-Boost & Stop-Loss ไม่จำกัด"]'::jsonb, true, 3),
  ('founder_pass', 'Founder Pass ตลอดชีพ', 'สิทธิ์ตลอดชีพจำกัดเพียง 50 ร้านค้าแรกเท่านั้น', 4990, 'lifetime', 15, 5000, 500, 50, 12, '["จ่ายครั้งเดียวใช้ได้ตลอดชีพ", "จำกัดเพียง 50 สิทธิ์เท่านั้น", "Gemini AI 500 ครั้ง/เดือน", "ปลดล็อกทุกฟีเจอร์และบอทอัตโนมัติ"]'::jsonb, true, 4)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.system_settings (key, group_name, value, description, is_public)
VALUES
  ('feature_flags', 'features', '{"ai_caption": true, "promptpay_qr": true, "founder_pass_sale": true, "line_oa_publish": true, "auto_retry_jobs": true}'::jsonb, 'สวิตช์เปิด-ปิดฟีเจอร์หลักของระบบ', true),
  ('platform_toggles', 'platforms', '{"facebook": true, "instagram": true, "line_oa": true, "tiktok": false, "threads": false}'::jsonb, 'สวิตช์เปิด-ปิดแพลตฟอร์มโซเชียล', true),
  ('maintenance_mode', 'system', '{"enabled": false, "message": "ระบบ PostDiao กำลังอัปเกรดความเสถียรชั่วคราว กรุณากลับมาใช้งานในอีกสักครู่ครับ"}'::jsonb, 'โหมดปิดปรับปรุงระบบชั่วคราว', true),
  ('global_announcement', 'system', '{"enabled": false, "message": "เปิดจองสิทธิ์ Founder Pass ตลอดชีพ เหลือเพียง 38/50 สิทธิ์สุดท้าย!", "style": "promo", "cta_url": "/billing"}'::jsonb, 'แถบประกาศแจ้งเตือนทั่วทั้งแอป', true),
  ('promptpay_config', 'payment', '{"promptpay_id": "0812345678", "account_name": "บจก. โพสต์เดียว เทคโนโลยี", "bank_name": "ธนาคารกสิกรไทย (KBank)", "auto_verify_slip": true, "support_line_url": "https://line.me/R/ti/p/@postdiao"}'::jsonb, 'ตั้งค่าบัญชีรับโอน PromptPay และช่องทางติดต่อ', true),
  ('branding_config', 'branding', '{"app_name": "PostDiao", "tagline": "โพสต์เดียว ครบทุกโซเชียล ยิงแอดอัตโนมัติด้วย AI", "support_email": "b.b.thodsawat@gmail.com"}'::jsonb, 'ข้อมูลแบรนด์และอีเมลผู้ดูแลระบบ', true)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.system_secrets (key_name, label, group_name, description, is_required, is_active)
VALUES
  ('GEMINI_API_KEY', 'Google Gemini AI API Key', 'ai', 'คีย์หลักสำหรับสร้างแคปชัน 3 แพลตฟอร์มด้วย Gemini AI', true, true),
  ('OPENAI_API_KEY', 'OpenAI Fallback API Key', 'ai', 'คีย์สำรองสำหรับระบบ AI Copywriting', false, true),
  ('LINE_CHANNEL_ACCESS_TOKEN', 'LINE OA Channel Access Token', 'line_oa', 'โทเค็นระยะยาวสำหรับบรอดแคสต์และดึงโควตา LINE Official Account', false, true),
  ('LINE_CHANNEL_SECRET', 'LINE OA Channel Secret', 'line_oa', 'รหัสลับสำหรับตรวจสอบ Webhook ของ LINE OA', false, true),
  ('META_APP_ID', 'Meta Developers App ID', 'social', 'App ID สำหรับเชื่อมต่อ Facebook Page, Instagram Business และ Meta Ads', false, true),
  ('META_APP_SECRET', 'Meta Developers App Secret', 'social', 'App Secret สำหรับแลก Long-Lived Token ของ Meta Graph API v21.0', false, true),
  ('INNGEST_EVENT_KEY', 'Inngest Event Key', 'inngest', 'คีย์ส่งงานคิวโพสต์ตั้งเวลาและบอทอัตโนมัติเข้า Inngest Queue', false, true),
  ('INNGEST_SIGNING_KEY', 'Inngest Signing Key', 'inngest', 'คีย์ยืนยันความปลอดภัยของ Inngest Worker', false, true),
  ('SLIP_VERIFY_API_KEY', 'SlipOK / PromptPay Verify API Key', 'payment', 'คีย์ตรวจสอบสลิปโอนเงินธนาคารอัตโนมัติ', false, true)
ON CONFLICT (key_name) DO NOTHING;

INSERT INTO public.ai_prompt_templates (name, category, tone, system_prompt, model_primary, model_fallback, max_tokens, temperature, is_active)
VALUES
  ('ขายสินค้าออนไลน์ (Social Commerce)', 'sales', 'friendly', 'เขียนแคปชันขายสินค้าที่เน้นจุดเด่นชัดเจน อ่านง่ายบนมือถือ ชวนทักแชทปิดการขายโดยไม่แต่งเติมราคาเกินจริง', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite', 600, 0.70, true),
  ('เล่าเรื่องแบรนด์และรีวิวลูกค้า (Storytelling)', 'branding', 'storytelling', 'เล่าเรื่องราวความตั้งใจของแบรนด์หรือความประทับใจจากผู้ใช้งานจริง สร้างความน่าเชื่อถือและชวนคอมเมนต์พูดคุย', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite', 650, 0.75, true),
  ('โปรโมชันเร่งตัดสินใจ (Flash Sale)', 'promo', 'urgent_promo', 'เขียนข้อความกระชับ เร้าใจ เน้นความคุ้มค่าและจำนวนจำกัดตามข้อมูลจริง พร้อมกระตุ้นให้กดปุ่มสั่งซื้อทันที', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite', 500, 0.65, true)
ON CONFLICT DO NOTHING;

-- Promote owner account if already registered
UPDATE public.profiles
SET role = 'owner_admin',
    status = 'active',
    updated_at = now()
WHERE lower(email) = 'b.b.thodsawat@gmail.com';
