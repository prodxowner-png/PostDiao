-- PostDiao Subscription & PromptPay QR Billing Migration (PostgreSQL + RLS Reference)
-- Note: Live AI Studio preview persists these identical entities in Firebase Firestore
-- (/subscriptions/{workspaceId}, /paymentSlips/{slipId}, /billingMeta/founderPass) with hardened security rules.

CREATE TABLE IF NOT EXISTS public.subscriptions (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  plan_code text NOT NULL DEFAULT 'trial'
    CHECK (plan_code IN ('trial', 'starter_monthly', 'starter_yearly', 'pro_monthly', 'pro_yearly', 'founder_pass')),
  status text NOT NULL DEFAULT 'trialing'
    CHECK (status IN ('trialing', 'active', 'expired')),
  expires_at timestamptz NULL,
  ai_quota_limit int NOT NULL DEFAULT 15 CHECK (ai_quota_limit >= 0),
  ai_quota_used int NOT NULL DEFAULT 0 CHECK (ai_quota_used >= 0),
  quota_reset_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  bot_rules_limit int NOT NULL DEFAULT 2,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payment_slips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  plan_code text NOT NULL
    CHECK (plan_code IN ('starter_monthly', 'starter_yearly', 'pro_monthly', 'pro_yearly', 'founder_pass')),
  amount_thb numeric(10, 2) NOT NULL CHECK (amount_thb > 0),
  slip_image_url text NOT NULL,
  slip_ref text UNIQUE NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  note text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_payment_slips_workspace_created
  ON public.payment_slips (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_slips_status_plan
  ON public.payment_slips (status, plan_code);

-- Auto-create 7-day trial subscription row when a new workspace is created
CREATE OR REPLACE FUNCTION public.handle_new_workspace_subscription()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  INSERT INTO public.subscriptions (
    workspace_id,
    plan_code,
    status,
    expires_at,
    ai_quota_limit,
    ai_quota_used,
    quota_reset_at,
    bot_rules_limit,
    updated_at
  ) VALUES (
    NEW.id,
    'trial',
    'trialing',
    now() + interval '7 days',
    15,
    0,
    now() + interval '30 days',
    2,
    now()
  )
  ON CONFLICT (workspace_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_create_trial_subscription ON public.workspaces;
CREATE TRIGGER trg_create_trial_subscription
  AFTER INSERT ON public.workspaces
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_workspace_subscription();

-- Enable Row Level Security (RLS)
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_slips ENABLE ROW LEVEL SECURITY;

-- Users can only read their own workspace's subscription
CREATE POLICY "Users can view own workspace subscription"
  ON public.subscriptions
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.workspaces w
      WHERE w.id = subscriptions.workspace_id
        AND w.owner_id = auth.uid()
    )
  );

-- Users can only read their own workspace's payment slips
CREATE POLICY "Users can view own workspace payment slips"
  ON public.payment_slips
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.workspaces w
      WHERE w.id = payment_slips.workspace_id
        AND w.owner_id = auth.uid()
    )
  );

-- Users can only insert pending payment slips for their own workspace
CREATE POLICY "Users can submit pending payment slips for own workspace"
  ON public.payment_slips
  FOR INSERT
  WITH CHECK (
    status = 'pending'
    AND slip_ref IS NULL
    AND reviewed_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.workspaces w
      WHERE w.id = payment_slips.workspace_id
        AND w.owner_id = auth.uid()
    )
  );
