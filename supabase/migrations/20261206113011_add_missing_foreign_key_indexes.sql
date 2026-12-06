CREATE INDEX IF NOT EXISTS idx_ad_insights_snapshots_campaign_workspace
  ON public.ad_insights_snapshots (ad_campaign_id, workspace_id);

CREATE INDEX IF NOT EXISTS idx_automation_rule_executions_rule_workspace
  ON public.automation_rule_executions (rule_id, workspace_id);