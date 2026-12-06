-- Close the six foreign-key index findings from Supabase Performance Advisor.
-- These tables are currently empty in Production; indexes are additive and do not
-- alter row data or access policies.
CREATE INDEX IF NOT EXISTS ad_campaigns_created_by_idx
  ON public.ad_campaigns(created_by);
CREATE INDEX IF NOT EXISTS oauth_states_user_id_idx
  ON public.oauth_states(user_id);
CREATE INDEX IF NOT EXISTS oauth_states_workspace_id_idx
  ON public.oauth_states(workspace_id);
CREATE INDEX IF NOT EXISTS payment_slips_plan_code_idx
  ON public.payment_slips(plan_code);
CREATE INDEX IF NOT EXISTS payment_slips_reviewed_by_idx
  ON public.payment_slips(reviewed_by);
CREATE INDEX IF NOT EXISTS payment_slips_submitted_by_idx
  ON public.payment_slips(submitted_by);

-- These tables intentionally have no client-facing read/write path. Explicit
-- deny-all policies document the boundary; service_role retains its intended
-- bypass-RLS access, still constrained by table grants.
CREATE POLICY founder_pass_meta_deny_client_access
  ON public.founder_pass_meta
  FOR ALL TO anon, authenticated
  USING (false)
  WITH CHECK (false);
CREATE POLICY oauth_states_deny_client_access
  ON public.oauth_states
  FOR ALL TO anon, authenticated
  USING (false)
  WITH CHECK (false);
