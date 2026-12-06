\set ON_ERROR_STOP on

INSERT INTO auth.users(id,email) VALUES
 ('00000000-0000-4000-8000-000000000001','workspace-owner@example.test'),
 ('00000000-0000-4000-8000-000000000002','platform-admin@example.test'),
 ('00000000-0000-4000-8000-000000000003','workspace-viewer@example.test');

SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
SET request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000001"}';

INSERT INTO public.workspaces(name,created_by)
VALUES ('Billing integration test','00000000-0000-4000-8000-000000000001')
RETURNING id AS workspace_id \gset
SET test.workspace_id = :'workspace_id';
INSERT INTO public.workspace_members(workspace_id,user_id,role) VALUES (:'workspace_id','00000000-0000-4000-8000-000000000003','viewer');

DO $$
BEGIN
  IF (SELECT count(*) FROM public.plans) <> 6 THEN
    RAISE EXCEPTION 'expected six canonical plans' USING ERRCODE='XX000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.plans
    WHERE code='starter_monthly' AND price_thb=390 AND jsonb_array_length(features)=4
  ) THEN RAISE EXCEPTION 'Starter monthly catalogue drifted' USING ERRCODE='XX000'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.plans
    WHERE code='starter_yearly' AND savings_badge='ประหยัด 2 เดือน'
  ) THEN RAISE EXCEPTION 'Starter yearly savings badge missing' USING ERRCODE='XX000'; END IF;
  IF (SELECT approved_seats FROM public.founder_pass_meta WHERE id='founder_pass') <> 12 THEN
    RAISE EXCEPTION 'Founder Pass early-adopter seed must start at 12' USING ERRCODE='XX000';
  END IF;
  RAISE NOTICE 'PASS: plan catalogue and 12 early-adopter Founder Pass seats match current product data';
END;
$$;

SET ROLE authenticated;

SELECT id AS workspace_id_check, plan_tier
FROM public.workspaces WHERE id=:'workspace_id';
SELECT workspace_id,plan_code,status,ai_quota_limit
FROM public.workspace_subscriptions WHERE workspace_id=:'workspace_id';

-- Existing-workspace lazy creation is idempotent.
SELECT (public.get_or_create_workspace_subscription(:'workspace_id')::public.workspace_subscriptions).plan_code AS lazy_plan;
SELECT (public.get_or_create_workspace_subscription(:'workspace_id')::public.workspace_subscriptions).workspace_id AS lazy_workspace;

-- Trial quota is atomic and blocks the 16th call.
DO $$
DECLARE i integer;
BEGIN
  FOR i IN 1..15 LOOP
    PERFORM public.increment_workspace_ai_quota(current_setting('test.workspace_id')::uuid);
  END LOOP;
  BEGIN
    PERFORM public.increment_workspace_ai_quota(current_setting('test.workspace_id')::uuid);
    RAISE EXCEPTION 'quota limit did not block the 16th request' USING ERRCODE='XX000';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    RAISE NOTICE 'PASS: trial quota blocked request 16';
  END;
END;
$$;

-- A member may only submit a slip with an uploaded object they own.
INSERT INTO storage.objects(bucket_id,name,owner_id)
VALUES ('payment-slips',:'workspace_id'||'/slip-1.png','00000000-0000-4000-8000-000000000001');

SELECT (public.submit_payment_slip(
  :'workspace_id','starter_monthly',:'workspace_id'||'/slip-1.png','TXN-1001','monthly renewal'
)).id AS payment_slip_id \gset
SET test.payment_slip_id = :'payment_slip_id';
SELECT set_config('test.slip_object_path', :'workspace_id'||'/slip-1.png', false);

SELECT id,status,plan_code,amount_thb,slip_object_path
FROM public.payment_slips WHERE id=:'payment_slip_id';

-- Financial records restrict workspace deletion; the row must remain after a failed delete.
RESET ROLE;
DO $$
DECLARE v_blocked boolean := false;
BEGIN
  BEGIN
    DELETE FROM public.workspaces WHERE id=current_setting('test.workspace_id')::uuid;
  EXCEPTION WHEN foreign_key_violation THEN
    v_blocked := true;
  END;
  IF NOT v_blocked OR NOT EXISTS (
    SELECT 1 FROM public.workspaces WHERE id=current_setting('test.workspace_id')::uuid
  ) THEN RAISE EXCEPTION 'workspace with financial history was deleted' USING ERRCODE='XX000'; END IF;
  RAISE NOTICE 'PASS: workspace deletion is blocked while payment history exists';
END;
$$;
SET ROLE authenticated;

-- Authenticated members can read slips but cannot update or delete linked receipt files.
DO $$
DECLARE v_rows integer;
BEGIN
  DELETE FROM storage.objects WHERE bucket_id='payment-slips'
    AND name=current_setting('test.slip_object_path');
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'linked payment slip file was deleted' USING ERRCODE='XX000'; END IF;

  BEGIN
    UPDATE public.payment_slips SET note='tampered'
    WHERE id=current_setting('test.payment_slip_id')::uuid;
    RAISE EXCEPTION 'authenticated user updated payment slip directly' USING ERRCODE='XX000';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: direct payment slip update denied';
  END;
END;
$$;

-- An owner may remove an orphaned upload before it is linked to a payment slip.
INSERT INTO storage.objects(bucket_id,name,owner_id)
VALUES ('payment-slips',:'workspace_id'||'/orphan-cleanup.png','00000000-0000-4000-8000-000000000001');
DELETE FROM storage.objects
WHERE bucket_id='payment-slips' AND name=:'workspace_id'||'/orphan-cleanup.png';

-- A viewer cannot upload a slip or call the billing submission RPC.
RESET ROLE;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
SET request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000003"}';
SET ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM public.submit_payment_slip(
      current_setting('test.workspace_id')::uuid,'starter_monthly',
      current_setting('test.workspace_id')||'/slip-1.png',NULL,'viewer attempt'
    );
    RAISE EXCEPTION 'viewer submitted a payment slip' USING ERRCODE='XX000';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: viewer cannot submit payment slip';
  END;
END;
$$;

-- A second slip cannot reuse a transfer reference.
RESET ROLE;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
SET request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000001"}';
SET ROLE authenticated;
INSERT INTO storage.objects(bucket_id,name,owner_id)
VALUES ('payment-slips',:'workspace_id'||'/slip-duplicate.png','00000000-0000-4000-8000-000000000001');
DO $$
BEGIN
  BEGIN
    PERFORM public.submit_payment_slip(
      current_setting('test.workspace_id')::uuid,
      'starter_monthly',
      current_setting('test.workspace_id')||'/slip-duplicate.png',
      'TXN-1001',
      'duplicate transfer reference'
    );
    RAISE EXCEPTION 'duplicate transfer reference was accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'PASS: duplicate transfer reference rejected';
  END;
END;
$$;

-- A file uploaded by another user cannot be submitted by this user.
INSERT INTO storage.objects(bucket_id,name,owner_id)
VALUES ('payment-slips',:'workspace_id'||'/other-owner.png','00000000-0000-4000-8000-000000000002');
DO $$
BEGIN
  BEGIN
    PERFORM public.submit_payment_slip(
      current_setting('test.workspace_id')::uuid,
      'starter_monthly',
      current_setting('test.workspace_id')||'/other-owner.png',
      NULL,
      'wrong file owner'
    );
    RAISE EXCEPTION 'foreign-owned slip image was accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: foreign-owned slip image rejected';
  END;
END;
$$;

-- Payment review is service-role-only and atomically updates subscription + audit.
RESET ROLE;
RESET request.jwt.claims;
SET ROLE service_role;
SELECT public.review_payment_slip(
  :'payment_slip_id','approve','00000000-0000-4000-8000-000000000002',NULL
) AS approved_result;
RESET ROLE;

SELECT status,plan_code,expires_at,ai_quota_limit,ai_quota_used
FROM public.workspace_subscriptions WHERE workspace_id=:'workspace_id';
SELECT status,reviewed_by IS NOT NULL AS reviewer_saved
FROM public.payment_slips WHERE id=:'payment_slip_id';
SELECT action,entity_type,entity_id
FROM public.audit_logs
WHERE entity_type='payment_slip' AND entity_id=:'payment_slip_id'
ORDER BY created_at DESC;

-- Founder Pass approval increments the 50-seat counter and creates a lifetime subscription.
SET request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000001"}';
SET ROLE authenticated;
INSERT INTO storage.objects(bucket_id,name,owner_id)
VALUES ('payment-slips',:'workspace_id'||'/founder-pass.png','00000000-0000-4000-8000-000000000001');
SELECT (public.submit_payment_slip(
  :'workspace_id','founder_pass',:'workspace_id'||'/founder-pass.png','TXN-FOUNDER-1','Founder Pass'
)).id AS founder_slip_id \gset
RESET ROLE;
RESET request.jwt.claims;
SET ROLE service_role;
SELECT public.review_payment_slip(
  :'founder_slip_id','approve','00000000-0000-4000-8000-000000000002',NULL
) AS founder_approved_result;
RESET ROLE;
SELECT approved_seats,max_seats FROM public.founder_pass_meta WHERE id='founder_pass';
SELECT plan_code,status,expires_at FROM public.workspace_subscriptions WHERE workspace_id=:'workspace_id';

-- The same workspace cannot consume a second lifetime Founder Pass seat.
SET request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000001"}';
SET ROLE authenticated;
INSERT INTO storage.objects(bucket_id,name,owner_id)
VALUES ('payment-slips',:'workspace_id'||'/founder-pass-duplicate.png','00000000-0000-4000-8000-000000000001');
SELECT (public.submit_payment_slip(
  :'workspace_id','founder_pass',:'workspace_id'||'/founder-pass-duplicate.png','TXN-FOUNDER-2','Duplicate Founder Pass'
)).id AS duplicate_founder_slip_id \gset
SET test.duplicate_founder_slip_id = :'duplicate_founder_slip_id';
RESET ROLE;
RESET request.jwt.claims;
SET ROLE service_role;
DO $$
BEGIN
  BEGIN
    PERFORM public.review_payment_slip(
      current_setting('test.duplicate_founder_slip_id')::uuid,
      'approve','00000000-0000-4000-8000-000000000002',NULL
    );
    RAISE EXCEPTION 'second Founder Pass for the same workspace was approved' USING ERRCODE='XX000';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    RAISE NOTICE 'PASS: duplicate Founder Pass entitlement rejected';
  END;
END;
$$;
RESET ROLE;
SELECT approved_seats=13 AS founder_seat_not_double_counted
FROM public.founder_pass_meta WHERE id='founder_pass';

-- A second review of an already-reviewed slip must fail.
RESET request.jwt.claims;
SET ROLE service_role;
DO $$
BEGIN
  BEGIN
    PERFORM public.review_payment_slip(
      current_setting('test.payment_slip_id')::uuid,
      'approve',
      '00000000-0000-4000-8000-000000000002',
      NULL
    );
    RAISE EXCEPTION 'reviewed slip was approved twice' USING ERRCODE='XX000';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    RAISE NOTICE 'PASS: second review rejected';
  END;
END;
$$;
RESET ROLE;

-- Privilege contract: public clients cannot review slips or delete payment rows.
DO $$
BEGIN
  IF has_table_privilege('anon','public.plans','SELECT') THEN
    RAISE EXCEPTION 'anon unexpectedly has plan access' USING ERRCODE='XX000';
  END IF;
  IF has_table_privilege('authenticated','public.payment_slips','UPDATE') THEN
    RAISE EXCEPTION 'authenticated unexpectedly has payment update access' USING ERRCODE='XX000';
  END IF;
  IF has_table_privilege('service_role','public.payment_slips','INSERT')
     OR has_table_privilege('service_role','public.payment_slips','UPDATE')
     OR has_table_privilege('service_role','public.payment_slips','DELETE') THEN
    RAISE EXCEPTION 'service_role unexpectedly has direct payment write access' USING ERRCODE='XX000';
  END IF;
  IF has_table_privilege('service_role','public.workspace_subscriptions','INSERT')
     OR has_table_privilege('service_role','public.workspace_subscriptions','UPDATE') THEN
    RAISE EXCEPTION 'service_role unexpectedly has direct subscription write access' USING ERRCODE='XX000';
  END IF;
  IF has_table_privilege('service_role','public.founder_pass_meta','UPDATE') THEN
    RAISE EXCEPTION 'service_role unexpectedly has direct Founder Pass counter update access' USING ERRCODE='XX000';
  END IF;
  IF has_table_privilege('service_role','public.oauth_states','DELETE') THEN
    RAISE EXCEPTION 'service_role unexpectedly has direct OAuth state delete access' USING ERRCODE='XX000';
  END IF;
  IF NOT has_table_privilege('service_role','public.oauth_states','INSERT') THEN
    RAISE EXCEPTION 'service_role cannot create OAuth state' USING ERRCODE='XX000';
  END IF;
  IF has_function_privilege('authenticated','public.review_payment_slip(uuid,text,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'authenticated unexpectedly can review payment slips' USING ERRCODE='XX000';
  END IF;
  IF NOT has_function_privilege('service_role','public.review_payment_slip(uuid,text,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'service_role cannot review payment slips' USING ERRCODE='XX000';
  END IF;
  RAISE NOTICE 'PASS: billing table and RPC grants are restricted';
END;
$$;

-- Verify append-only triggers as the table owner, not merely missing client grants.
RESET ROLE;
RESET request.jwt.claims;
DO $$
DECLARE v_update_blocked boolean := false;
        v_delete_blocked boolean := false;
        v_truncate_blocked boolean := false;
BEGIN
  BEGIN
    UPDATE public.audit_logs SET summary='tampered'
    WHERE entity_id=current_setting('test.payment_slip_id')::uuid;
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_update_blocked := true;
  END;
  BEGIN
    DELETE FROM public.audit_logs
    WHERE entity_id=current_setting('test.payment_slip_id')::uuid;
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_delete_blocked := true;
  END;
  BEGIN
    EXECUTE 'TRUNCATE TABLE public.audit_logs';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_truncate_blocked := true;
  END;
  IF NOT v_update_blocked OR NOT v_delete_blocked OR NOT v_truncate_blocked THEN
    RAISE EXCEPTION 'audit log append-only triggers did not block every mutation' USING ERRCODE='XX000';
  END IF;
  RAISE NOTICE 'PASS: audit log UPDATE, DELETE, and TRUNCATE triggers are append-only';
END;
$$;

-- OAuth state is single-use.
INSERT INTO public.oauth_states(state_hash,user_id,workspace_id,expires_at)
VALUES (repeat('a',64),'00000000-0000-4000-8000-000000000001',:'workspace_id',now()+interval '5 minutes');
RESET request.jwt.claims;
SET ROLE service_role;
SELECT public.consume_oauth_state(repeat('a',64)) AS first_consume;
SELECT public.consume_oauth_state(repeat('a',64)) IS NULL AS second_consume_is_null;
RESET ROLE;

-- Ad budget reservation reads the cap from ad_accounts and serializes on the account row.
INSERT INTO public.ad_accounts
  (workspace_id,platform,platform_ad_account_id,account_name,currency,account_status,
   access_token_encrypted,token_expires_at,daily_spend_cap,is_active)
VALUES
  (:'workspace_id','facebook','act_test_01','Test Ad Account','THB',1,
   'iv:tag:cipher',now()+interval '1 day',1000,true)
RETURNING id AS ad_account_id \gset
SET test.ad_account_id = :'ad_account_id';

INSERT INTO public.ad_accounts(
  workspace_id,platform,platform_ad_account_id,account_name,currency,
  account_status,is_active,access_token_encrypted
)
VALUES (
  :'workspace_id','facebook','act_disabled_test','Disabled test account','THB',
  1,false,'encrypted-test-token'
)
RETURNING id AS disabled_ad_account_id \gset
SET test.disabled_ad_account_id = :'disabled_ad_account_id';

RESET request.jwt.claims;
SET ROLE service_role;
DO $$
BEGIN
  BEGIN
    PERFORM public.reserve_ad_campaign(
      current_setting('test.workspace_id')::uuid,
      current_setting('test.disabled_ad_account_id')::uuid,
      'Disabled account campaign','traffic',100,'disabled-account-test-001',
      '00000000-0000-4000-8000-000000000001'
    );
    RAISE EXCEPTION 'disabled ad account accepted a budget reservation' USING ERRCODE='XX000';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM NOT LIKE '%ad_account_not_active%' THEN RAISE; END IF;
    RAISE NOTICE 'PASS: inactive ad account cannot reserve budget';
  END;
END;
$$;
RESET ROLE;
RESET request.jwt.claims;
SET ROLE service_role;
SELECT (public.reserve_ad_campaign(
  :'workspace_id',:'ad_account_id','Budget Test Campaign','traffic',600,'idempotency-test-001',
  '00000000-0000-4000-8000-000000000001'
)).id AS campaign_id \gset

SELECT (public.reserve_ad_campaign(
  :'workspace_id',:'ad_account_id','Budget Test Campaign','traffic',600,'idempotency-test-001',
  '00000000-0000-4000-8000-000000000001'
)).id = :'campaign_id'::uuid AS duplicate_idempotency_returns_same_campaign;

DO $$
BEGIN
  BEGIN
    PERFORM public.reserve_ad_campaign(
      current_setting('test.workspace_id')::uuid,
      current_setting('test.ad_account_id')::uuid,
      'Over cap campaign','traffic',500,'idempotency-test-002',
      '00000000-0000-4000-8000-000000000001'
    );
    RAISE EXCEPTION 'ad budget cap did not block over-budget reservation' USING ERRCODE='XX000';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    RAISE NOTICE 'PASS: ad budget cap blocked over-budget reservation';
  END;
END;
$$;

SELECT public.finalize_ad_campaign_launch(
  :'workspace_id',:'campaign_id','active',
  'meta-campaign-1','meta-adset-1','meta-creative-1','meta-ad-1'
) AS finalized_campaign;
RESET ROLE;

SELECT status,daily_budget,launch_reservation_expires_at IS NULL AS reservation_cleared
FROM public.ad_campaigns WHERE id=:'campaign_id';

-- The now-active 600 THB campaign leaves insufficient headroom for another 500 THB campaign.
RESET request.jwt.claims;
SET ROLE service_role;
DO $$
BEGIN
  BEGIN
    PERFORM public.reserve_ad_campaign(
      current_setting('test.workspace_id')::uuid,
      current_setting('test.ad_account_id')::uuid,
      'Second over cap campaign','traffic',500,'idempotency-test-003',
      '00000000-0000-4000-8000-000000000001'
    );
    RAISE EXCEPTION 'active campaign budget cap did not block new reservation' USING ERRCODE='XX000';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    RAISE NOTICE 'PASS: active campaign budget counted against cap';
  END;
END;
$$;
RESET ROLE;

-- Expired draft reservations are atomically marked error, audited, and released from the cap.
RESET request.jwt.claims;
SET ROLE service_role;
SELECT (public.reserve_ad_campaign(
  :'workspace_id',:'ad_account_id','Expiring reservation','traffic',300,'expiring-test-001',
  '00000000-0000-4000-8000-000000000001'
)).id AS expiring_campaign_id \gset
RESET ROLE;
UPDATE public.ad_campaigns
SET launch_reservation_expires_at=now()-interval '1 second'
WHERE id=:'expiring_campaign_id';
RESET request.jwt.claims;
SET ROLE service_role;
DO $$
DECLARE v_campaign public.ad_campaigns; v_replacement public.ad_campaigns;
BEGIN
  v_campaign := public.reserve_ad_campaign(
    current_setting('test.workspace_id')::uuid,
    current_setting('test.ad_account_id')::uuid,
    'Expiring reservation','traffic',300,'expiring-test-001',
    '00000000-0000-4000-8000-000000000001'
  );
  IF v_campaign.status <> 'error' THEN
    RAISE EXCEPTION 'expired reservation was not transitioned to error' USING ERRCODE='XX000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.audit_logs
    WHERE action='ads.campaign.reservation_expired' AND entity_id=v_campaign.id
  ) THEN RAISE EXCEPTION 'reservation expiry audit event missing' USING ERRCODE='XX000'; END IF;
  v_replacement := public.reserve_ad_campaign(
    current_setting('test.workspace_id')::uuid,
    current_setting('test.ad_account_id')::uuid,
    'Replacement reservation','traffic',300,'expiring-test-002',
    '00000000-0000-4000-8000-000000000001'
  );
  IF v_replacement.status <> 'draft' THEN
    RAISE EXCEPTION 'released budget was not available to a new reservation' USING ERRCODE='XX000';
  END IF;
  RAISE NOTICE 'PASS: expired reservation released, audited, and budget reused';
END;
$$;
RESET ROLE;

SELECT 'LOCAL_FUNCTIONAL_TESTS_COMPLETED' AS result;
