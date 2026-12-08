-- Idempotent snapshot of the Firebase-backed PostDiao billing persistence layer.
-- The application server verifies Firebase ID tokens before calling these service_role-only RPCs.
create schema if not exists private;

create table if not exists private.firebase_workspace_bindings (
  firebase_workspace_id text not null,
  firebase_owner_uid text not null,
  workspace_id uuid not null,
  created_at timestamptz default now() not null,
  constraint firebase_owner_uid_nonempty CHECK (length(btrim(firebase_owner_uid)) >= 1 AND length(btrim(firebase_owner_uid)) <= 128),
  constraint firebase_workspace_id_nonempty CHECK (length(btrim(firebase_workspace_id)) >= 1 AND length(btrim(firebase_workspace_id)) <= 128),
  constraint firebase_workspace_bindings_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
  constraint firebase_workspace_bindings_pkey PRIMARY KEY (firebase_workspace_id),
  constraint firebase_workspace_bindings_workspace_id_key UNIQUE (workspace_id)
);
alter table private.firebase_workspace_bindings enable row level security;

create table if not exists private.firebase_payment_slips (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  firebase_submitter_uid text not null,
  plan_code text not null,
  amount_thb numeric(12,2) not null,
  slip_object_path text not null,
  transfer_ref text,
  idempotency_key text not null,
  status text default 'pending'::text not null,
  note text default ''::text not null,
  rejection_reason text,
  firebase_reviewer_uid text,
  reviewed_at timestamptz,
  created_at timestamptz default now() not null,
  constraint firebase_payment_slips_amount_thb_check CHECK (amount_thb > 0::numeric),
  constraint firebase_payment_slips_note_check CHECK (char_length(note) <= 500),
  constraint firebase_payment_slips_status_check CHECK (status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])),
  constraint firebase_payment_slips_transfer_ref_length CHECK (transfer_ref IS NULL OR char_length(transfer_ref) >= 3 AND char_length(transfer_ref) <= 160),
  constraint firebase_payment_slips_plan_code_fkey FOREIGN KEY (plan_code) REFERENCES plans(code) ON UPDATE RESTRICT ON DELETE RESTRICT,
  constraint firebase_payment_slips_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
  constraint firebase_payment_slips_pkey PRIMARY KEY (id),
  constraint firebase_payment_slips_idempotency_unique UNIQUE (workspace_id, idempotency_key),
  constraint firebase_payment_slips_slip_object_path_key UNIQUE (slip_object_path)
);
alter table private.firebase_payment_slips enable row level security;

create table if not exists private.ai_quota_reservations (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  request_key text not null,
  firebase_actor_uid text not null,
  status text default 'reserved'::text not null,
  created_at timestamptz default now() not null,
  finalized_at timestamptz,
  constraint ai_quota_reservations_status_check CHECK (status = ANY (ARRAY['reserved'::text, 'consumed'::text, 'released'::text])),
  constraint ai_quota_reservations_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
  constraint ai_quota_reservations_pkey PRIMARY KEY (id),
  constraint ai_quota_reservations_workspace_id_request_key_key UNIQUE (workspace_id, request_key)
);
alter table private.ai_quota_reservations enable row level security;

create table if not exists private.billing_audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY not null,
  workspace_id uuid,
  actor_firebase_uid text not null,
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata jsonb default '{}'::jsonb not null,
  created_at timestamptz default now() not null,
  constraint billing_audit_events_metadata_check CHECK (jsonb_typeof(metadata) = 'object'::text),
  constraint billing_audit_events_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT,
  constraint billing_audit_events_pkey PRIMARY KEY (id)
);
alter table private.billing_audit_events enable row level security;

CREATE INDEX IF NOT EXISTS ai_quota_reservations_workspace_status_idx ON private.ai_quota_reservations USING btree (workspace_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS billing_audit_events_workspace_created_idx ON private.billing_audit_events USING btree (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS firebase_payment_slips_plan_code_idx ON private.firebase_payment_slips USING btree (plan_code);
CREATE INDEX IF NOT EXISTS firebase_payment_slips_status_created_idx ON private.firebase_payment_slips USING btree (status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS firebase_payment_slips_transfer_ref_unique ON private.firebase_payment_slips USING btree (transfer_ref) WHERE (transfer_ref IS NOT NULL);
CREATE INDEX IF NOT EXISTS firebase_payment_slips_workspace_created_idx ON private.firebase_payment_slips USING btree (workspace_id, created_at DESC);

CREATE OR REPLACE FUNCTION private.assert_billing_service_role()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if coalesce(auth.jwt()->>'role', current_setting('role', true), '') <> 'service_role' then
    raise exception 'billing service role required' using errcode = '42501';
  end if;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.ensure_firebase_workspace(p_firebase_workspace_id text, p_firebase_owner_uid text, p_workspace_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_workspace_id uuid;
  v_existing_owner text;
begin
  perform private.assert_billing_service_role();
  if p_firebase_workspace_id is null or length(btrim(p_firebase_workspace_id)) not between 1 and 128
     or p_firebase_owner_uid is null or length(btrim(p_firebase_owner_uid)) not between 1 and 128 then
    raise exception 'invalid firebase workspace identity' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_firebase_workspace_id, 0));

  select b.workspace_id, b.firebase_owner_uid
    into v_workspace_id, v_existing_owner
  from private.firebase_workspace_bindings b
  where b.firebase_workspace_id = p_firebase_workspace_id
  for update;

  if found then
    if v_existing_owner is distinct from p_firebase_owner_uid then
      raise exception 'firebase workspace owner mismatch' using errcode = '42501';
    end if;
    return v_workspace_id;
  end if;

  insert into public.workspaces (name, plan_tier, created_by)
  values (left(coalesce(nullif(btrim(p_workspace_name), ''), 'PostDiao Store'), 120), 'free', null)
  returning id into v_workspace_id;

  insert into private.firebase_workspace_bindings
    (firebase_workspace_id, firebase_owner_uid, workspace_id)
  values (p_firebase_workspace_id, p_firebase_owner_uid, v_workspace_id);

  return v_workspace_id;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.finalize_firebase_ai_quota(p_reservation_id uuid, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_res private.ai_quota_reservations%rowtype;
  v_sub public.workspace_subscriptions%rowtype;
begin
  perform private.assert_billing_service_role();
  if p_action not in ('consume','release') then raise exception 'invalid quota action' using errcode = '22023'; end if;
  select * into v_res from private.ai_quota_reservations where id = p_reservation_id for update;
  if not found then raise exception 'quota reservation not found' using errcode = 'P0002'; end if;
  if v_res.status <> 'reserved' then
    select * into v_sub from public.workspace_subscriptions where workspace_id = v_res.workspace_id;
    return jsonb_build_object('reservation', to_jsonb(v_res), 'subscription', to_jsonb(v_sub), 'idempotent', true);
  end if;

  update private.ai_quota_reservations set status = case when p_action = 'consume' then 'consumed' else 'released' end,
    finalized_at = now() where id = p_reservation_id returning * into v_res;
  if p_action = 'release' then
    update public.workspace_subscriptions set ai_quota_used = greatest(ai_quota_used - 1, 0), updated_at = now()
      where workspace_id = v_res.workspace_id returning * into v_sub;
  else
    select * into v_sub from public.workspace_subscriptions where workspace_id = v_res.workspace_id;
  end if;
  insert into private.billing_audit_events
    (workspace_id, actor_firebase_uid, action, entity_type, entity_id, metadata)
  values
    (v_res.workspace_id, v_res.firebase_actor_uid, 'ai_quota.' || p_action,
     'ai_quota_reservation', v_res.id::text, '{}'::jsonb);
  return jsonb_build_object('reservation', to_jsonb(v_res), 'subscription', to_jsonb(v_sub), 'idempotent', false);
end;
$function$
;

CREATE OR REPLACE FUNCTION private.get_firebase_billing_status(p_firebase_workspace_id text, p_firebase_owner_uid text, p_workspace_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_workspace_id uuid;
  v_sub public.workspace_subscriptions%rowtype;
  v_trial public.plans%rowtype;
  v_founder public.founder_pass_meta%rowtype;
  v_slips jsonb;
begin
  perform private.assert_billing_service_role();
  v_workspace_id := private.ensure_firebase_workspace(p_firebase_workspace_id, p_firebase_owner_uid, p_workspace_name);

  select * into v_trial from public.plans where code = 'trial' and is_active = true;
  if not found then raise exception 'active trial plan is not configured'; end if;

  insert into public.workspace_subscriptions
    (workspace_id, plan_code, status, expires_at, ai_quota_limit, ai_quota_used, quota_reset_at, bot_rules_limit)
  values
    (v_workspace_id, v_trial.code, 'trialing',
     now() + make_interval(days => coalesce(v_trial.duration_days, 7)),
     v_trial.ai_quota_limit, 0, now() + interval '30 days', v_trial.bot_rules_limit)
  on conflict (workspace_id) do nothing;

  select * into v_sub from public.workspace_subscriptions where workspace_id = v_workspace_id;
  if v_sub.quota_reset_at <= now() then
    update public.workspace_subscriptions
      set ai_quota_used = 0, quota_reset_at = now() + interval '30 days', updated_at = now()
      where workspace_id = v_workspace_id returning * into v_sub;
  end if;
  if v_sub.expires_at is not null and v_sub.expires_at <= now() and v_sub.status <> 'expired' then
    update public.workspace_subscriptions set status = 'expired', updated_at = now()
      where workspace_id = v_workspace_id returning * into v_sub;
  end if;

  select * into v_founder from public.founder_pass_meta where id = 'founder_pass';
  select coalesce(jsonb_agg(to_jsonb(s) order by s.created_at desc), '[]'::jsonb)
    into v_slips from private.firebase_payment_slips s where s.workspace_id = v_workspace_id;

  return jsonb_build_object(
    'workspaceId', p_firebase_workspace_id,
    'subscription', to_jsonb(v_sub),
    'slips', v_slips,
    'founderPass', jsonb_build_object(
      'approvedSeats', v_founder.approved_seats,
      'remainingSeats', greatest(v_founder.max_seats - v_founder.approved_seats, 0),
      'maxSeats', v_founder.max_seats
    )
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION private.get_firebase_founder_pass_stats()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_meta public.founder_pass_meta%rowtype;
begin
  perform private.assert_billing_service_role();
  select * into v_meta from public.founder_pass_meta where id = 'founder_pass';
  return jsonb_build_object(
    'approvedSeats', v_meta.approved_seats,
    'remainingSeats', greatest(v_meta.max_seats - v_meta.approved_seats, 0),
    'maxSeats', v_meta.max_seats
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION private.list_firebase_payment_slips(p_status text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
  perform private.assert_billing_service_role();
  if p_status is not null and p_status not in ('pending','approved','rejected') then
    raise exception 'invalid payment status filter' using errcode = '22023';
  end if;
  select coalesce(
    jsonb_agg(
      to_jsonb(s) || jsonb_build_object(
        'firebase_workspace_id', b.firebase_workspace_id,
        'firebase_owner_uid', b.firebase_owner_uid,
        'workspace_name', w.name
      )
      order by s.created_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from private.firebase_payment_slips s
  join private.firebase_workspace_bindings b on b.workspace_id = s.workspace_id
  join public.workspaces w on w.id = s.workspace_id
  where p_status is null or s.status = p_status;
  return v_result;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.reject_billing_audit_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  raise exception 'billing audit events are append-only' using errcode = '55000';
end;
$function$
;

CREATE OR REPLACE FUNCTION private.reserve_firebase_ai_quota(p_firebase_workspace_id text, p_firebase_owner_uid text, p_workspace_name text, p_request_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_workspace_id uuid;
  v_sub public.workspace_subscriptions%rowtype;
  v_res private.ai_quota_reservations%rowtype;
begin
  perform private.assert_billing_service_role();
  if p_request_key is null or length(btrim(p_request_key)) not between 8 and 160 then
    raise exception 'invalid AI quota request key' using errcode = '22023';
  end if;
  v_workspace_id := private.ensure_firebase_workspace(p_firebase_workspace_id, p_firebase_owner_uid, p_workspace_name);

  select * into v_res from private.ai_quota_reservations
    where workspace_id = v_workspace_id and request_key = p_request_key;
  if found then return jsonb_build_object('reservation', to_jsonb(v_res), 'idempotent', true); end if;

  select * into v_sub from public.workspace_subscriptions where workspace_id = v_workspace_id for update;
  if not found then
    perform private.get_firebase_billing_status(p_firebase_workspace_id, p_firebase_owner_uid, p_workspace_name);
    select * into v_sub from public.workspace_subscriptions where workspace_id = v_workspace_id for update;
  end if;
  if v_sub.quota_reset_at <= now() then
    update public.workspace_subscriptions set ai_quota_used = 0,
      quota_reset_at = now() + interval '30 days', updated_at = now()
      where workspace_id = v_workspace_id returning * into v_sub;
  end if;
  if v_sub.status = 'expired' or (v_sub.expires_at is not null and v_sub.expires_at <= now()) then
    raise exception 'subscription_expired' using errcode = 'P0001';
  end if;
  if v_sub.ai_quota_used >= v_sub.ai_quota_limit then
    raise exception 'ai_quota_exceeded' using errcode = 'P0001';
  end if;

  update public.workspace_subscriptions set ai_quota_used = ai_quota_used + 1, updated_at = now()
    where workspace_id = v_workspace_id returning * into v_sub;
  insert into private.ai_quota_reservations (workspace_id, request_key, firebase_actor_uid)
    values (v_workspace_id, p_request_key, p_firebase_owner_uid)
    returning * into v_res;
  insert into private.billing_audit_events
    (workspace_id, actor_firebase_uid, action, entity_type, entity_id, metadata)
  values
    (v_workspace_id, p_firebase_owner_uid, 'ai_quota.reserved', 'ai_quota_reservation',
     v_res.id::text, jsonb_build_object('requestKey', p_request_key));
  return jsonb_build_object('reservation', to_jsonb(v_res), 'subscription', to_jsonb(v_sub), 'idempotent', false);
end;
$function$
;

CREATE OR REPLACE FUNCTION private.review_firebase_payment_slip(p_slip_id uuid, p_action text, p_reviewer_firebase_uid text, p_rejection_reason text DEFAULT NULL::text, p_transfer_ref text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_slip private.firebase_payment_slips%rowtype;
  v_sub public.workspace_subscriptions%rowtype;
  v_plan public.plans%rowtype;
  v_founder public.founder_pass_meta%rowtype;
  v_trial public.plans%rowtype;
begin
  perform private.assert_billing_service_role();
  if p_action not in ('approve','reject') or p_reviewer_firebase_uid is null or length(btrim(p_reviewer_firebase_uid)) = 0 then
    raise exception 'invalid payment review request' using errcode = '22023';
  end if;

  select * into v_slip from private.firebase_payment_slips where id = p_slip_id for update;
  if not found then raise exception 'payment slip not found' using errcode = 'P0002'; end if;
  if v_slip.status <> 'pending' then raise exception 'payment slip already reviewed' using errcode = '55000'; end if;

  if p_action = 'reject' then
    update private.firebase_payment_slips
      set status = 'rejected', rejection_reason = left(coalesce(nullif(btrim(p_rejection_reason), ''), 'ข้อมูลสลิปไม่ถูกต้อง'), 500),
          firebase_reviewer_uid = p_reviewer_firebase_uid, reviewed_at = now()
      where id = p_slip_id returning * into v_slip;
  else
    select * into v_plan from public.plans where code = v_slip.plan_code and is_active = true;
    if not found then raise exception 'plan is unavailable' using errcode = '22023'; end if;
    select * into v_sub from public.workspace_subscriptions where workspace_id = v_slip.workspace_id for update;
    if not found then
      select * into v_trial from public.plans where code = 'trial' and is_active = true;
      insert into public.workspace_subscriptions
        (workspace_id, plan_code, status, expires_at, ai_quota_limit, ai_quota_used, quota_reset_at, bot_rules_limit)
      values
        (v_slip.workspace_id, v_trial.code, 'trialing',
         now() + make_interval(days => coalesce(v_trial.duration_days, 7)),
         v_trial.ai_quota_limit, 0, now() + interval '30 days', v_trial.bot_rules_limit)
      on conflict (workspace_id) do nothing;
      select * into v_sub from public.workspace_subscriptions where workspace_id = v_slip.workspace_id for update;
    end if;

    if v_slip.plan_code = 'founder_pass' then
      if v_sub.plan_code = 'founder_pass' and v_sub.status = 'active' then
        raise exception 'workspace_already_has_founder_pass' using errcode = 'P0001';
      end if;
      select * into v_founder from public.founder_pass_meta where id = 'founder_pass' for update;
      if not found or v_founder.approved_seats >= v_founder.max_seats then
        raise exception 'founder_pass_sold_out' using errcode = 'P0001';
      end if;
      update public.founder_pass_meta
        set approved_seats = approved_seats + 1, updated_at = now()
        where id = 'founder_pass' returning * into v_founder;
    end if;

    update public.workspace_subscriptions
      set plan_code = v_plan.code,
          status = 'active',
          expires_at = case when v_plan.billing_cycle = 'lifetime' then null
                            else now() + make_interval(days => coalesce(v_plan.duration_days, 30)) end,
          ai_quota_limit = v_plan.ai_quota_limit,
          ai_quota_used = 0,
          quota_reset_at = now() + interval '30 days',
          bot_rules_limit = v_plan.bot_rules_limit,
          updated_at = now()
      where workspace_id = v_slip.workspace_id returning * into v_sub;

    update private.firebase_payment_slips
      set status = 'approved', firebase_reviewer_uid = p_reviewer_firebase_uid,
          reviewed_at = now(), transfer_ref = coalesce(nullif(btrim(p_transfer_ref), ''), transfer_ref)
      where id = p_slip_id returning * into v_slip;
  end if;

  insert into private.billing_audit_events
    (workspace_id, actor_firebase_uid, action, entity_type, entity_id, metadata)
  values
    (v_slip.workspace_id, p_reviewer_firebase_uid, 'payment_slip.' || p_action,
     'payment_slip', v_slip.id::text, jsonb_build_object('planCode', v_slip.plan_code));

  return jsonb_build_object('slip', to_jsonb(v_slip), 'subscription', to_jsonb(v_sub));
end;
$function$
;

CREATE OR REPLACE FUNCTION private.submit_firebase_payment_slip(p_firebase_workspace_id text, p_firebase_owner_uid text, p_workspace_name text, p_plan_code text, p_slip_object_path text, p_idempotency_key text, p_transfer_ref text DEFAULT NULL::text, p_note text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_workspace_id uuid;
  v_plan public.plans%rowtype;
  v_slip private.firebase_payment_slips%rowtype;
  v_rows integer;
begin
  perform private.assert_billing_service_role();
  v_workspace_id := private.ensure_firebase_workspace(p_firebase_workspace_id, p_firebase_owner_uid, p_workspace_name);
  if p_idempotency_key is null or length(btrim(p_idempotency_key)) not between 8 and 160 then
    raise exception 'invalid idempotency key' using errcode = '22023';
  end if;
  if p_slip_object_path is null or p_slip_object_path !~ ('^' || v_workspace_id::text || '/[A-Za-z0-9][A-Za-z0-9._-]*$') then
    raise exception 'invalid payment slip object path' using errcode = '22023';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'payment-slips' and o.name = p_slip_object_path
  ) then
    raise exception 'payment slip object not found in private storage' using errcode = '22023';
  end if;
  if p_transfer_ref is not null and char_length(btrim(p_transfer_ref)) not between 3 and 160 then
    raise exception 'invalid transfer reference' using errcode = '22023';
  end if;
  select * into v_plan from public.plans where code = p_plan_code and is_active = true and price_thb > 0;
  if not found then raise exception 'plan is unavailable for payment' using errcode = '22023'; end if;

  insert into private.firebase_payment_slips
    (workspace_id, firebase_submitter_uid, plan_code, amount_thb, slip_object_path, transfer_ref, idempotency_key, note)
  values
    (v_workspace_id, p_firebase_owner_uid, v_plan.code, v_plan.price_thb, p_slip_object_path,
     nullif(btrim(p_transfer_ref), ''), p_idempotency_key, left(btrim(coalesce(p_note, '')), 500))
  on conflict (workspace_id, idempotency_key) do nothing
  returning * into v_slip;

  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    select * into v_slip from private.firebase_payment_slips
    where workspace_id = v_workspace_id and idempotency_key = p_idempotency_key;
  else
    insert into private.billing_audit_events
      (workspace_id, actor_firebase_uid, action, entity_type, entity_id, metadata)
    values
      (v_workspace_id, p_firebase_owner_uid, 'payment_slip.submitted', 'payment_slip', v_slip.id::text,
       jsonb_build_object('planCode', v_slip.plan_code, 'amountThb', v_slip.amount_thb));
  end if;

  return to_jsonb(v_slip);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.billing_finalize_ai_quota(p_reservation_id uuid, p_action text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ select private.finalize_firebase_ai_quota($1,$2); $function$
;

CREATE OR REPLACE FUNCTION public.billing_founder_pass_stats()
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ select private.get_firebase_founder_pass_stats(); $function$
;

CREATE OR REPLACE FUNCTION public.billing_get_status(p_firebase_workspace_id text, p_firebase_owner_uid text, p_workspace_name text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ select private.get_firebase_billing_status($1,$2,$3); $function$
;

CREATE OR REPLACE FUNCTION public.billing_list_slips(p_status text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ select private.list_firebase_payment_slips($1); $function$
;

CREATE OR REPLACE FUNCTION public.billing_reserve_ai_quota(p_firebase_workspace_id text, p_firebase_owner_uid text, p_workspace_name text, p_request_key text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ select private.reserve_firebase_ai_quota($1,$2,$3,$4); $function$
;

CREATE OR REPLACE FUNCTION public.billing_review_slip(p_slip_id uuid, p_action text, p_reviewer_firebase_uid text, p_rejection_reason text DEFAULT NULL::text, p_transfer_ref text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ select private.review_firebase_payment_slip($1,$2,$3,$4,$5); $function$
;

CREATE OR REPLACE FUNCTION public.billing_submit_slip(p_firebase_workspace_id text, p_firebase_owner_uid text, p_workspace_name text, p_plan_code text, p_slip_object_path text, p_idempotency_key text, p_transfer_ref text DEFAULT NULL::text, p_note text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ select private.submit_firebase_payment_slip($1,$2,$3,$4,$5,$6,$7,$8); $function$
;

drop trigger if exists billing_audit_events_append_only on private.billing_audit_events;
CREATE TRIGGER billing_audit_events_append_only BEFORE DELETE OR UPDATE ON private.billing_audit_events FOR EACH ROW EXECUTE FUNCTION private.reject_billing_audit_mutation();

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;
revoke all on all tables in schema private from public, anon, authenticated, service_role;
revoke all on all sequences in schema private from public, anon, authenticated, service_role;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.assert_billing_service_role() to service_role;
grant execute on function private.ensure_firebase_workspace(text, text, text) to service_role;
grant execute on function private.finalize_firebase_ai_quota(uuid, text) to service_role;
grant execute on function private.get_firebase_billing_status(text, text, text) to service_role;
grant execute on function private.get_firebase_founder_pass_stats() to service_role;
grant execute on function private.list_firebase_payment_slips(text) to service_role;
grant execute on function private.reject_billing_audit_mutation() to service_role;
grant execute on function private.reserve_firebase_ai_quota(text, text, text, text) to service_role;
grant execute on function private.review_firebase_payment_slip(uuid, text, text, text, text) to service_role;
grant execute on function private.submit_firebase_payment_slip(text, text, text, text, text, text, text, text) to service_role;
revoke all on function public.billing_finalize_ai_quota(uuid, text) from public, anon, authenticated;
grant execute on function public.billing_finalize_ai_quota(uuid, text) to service_role;
revoke all on function public.billing_founder_pass_stats() from public, anon, authenticated;
grant execute on function public.billing_founder_pass_stats() to service_role;
revoke all on function public.billing_get_status(text, text, text) from public, anon, authenticated;
grant execute on function public.billing_get_status(text, text, text) to service_role;
revoke all on function public.billing_list_slips(text) from public, anon, authenticated;
grant execute on function public.billing_list_slips(text) to service_role;
revoke all on function public.billing_reserve_ai_quota(text, text, text, text) from public, anon, authenticated;
grant execute on function public.billing_reserve_ai_quota(text, text, text, text) to service_role;
revoke all on function public.billing_review_slip(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.billing_review_slip(uuid, text, text, text, text) to service_role;
revoke all on function public.billing_submit_slip(text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.billing_submit_slip(text, text, text, text, text, text, text, text) to service_role;
