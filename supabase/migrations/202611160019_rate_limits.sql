create table private.rate_limit_buckets (
  operation text not null,
  subject bytea not null,
  used integer not null,
  expires_at timestamptz not null,
  primary key (operation, subject)
);
create index rate_limit_expiry on private.rate_limit_buckets (expires_at);

create table private.otp_rate_key (
  singleton boolean primary key check (singleton),
  secret bytea not null
);
insert into private.otp_rate_key values (true, extensions.gen_random_bytes(32));
revoke all on private.rate_limit_buckets, private.otp_rate_key
  from public, anon, authenticated, service_role;

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('expire-interviewflow-rate-limits', '*/5 * * * *',
  $$delete from private.rate_limit_buckets where expires_at <= now()$$);

-- Returns zero when admitted and a rounded-up delay when the window is full.
-- The row lock serializes requests for the same operation and subject.
create function private.take_rate_limit(
  p_operation text, p_subject bytea, p_limit integer, p_window interval
) returns integer
language plpgsql set search_path = '' as $$
declare
  checked_at timestamptz := clock_timestamp();
  expires timestamptz;
begin
  insert into private.rate_limit_buckets as b values
    (p_operation, p_subject, 1, checked_at + p_window)
  on conflict (operation, subject) do update set
    used = case when b.expires_at <= checked_at then 1 else b.used + 1 end,
    expires_at = case when b.expires_at <= checked_at then checked_at + p_window else b.expires_at end
  where b.expires_at <= checked_at or b.used < p_limit;

  if found then return 0; end if;

  select expires_at into strict expires from private.rate_limit_buckets
  where operation = p_operation and subject = p_subject;
  return greatest(1, ceil(extract(epoch from expires - clock_timestamp()))::integer);
end $$;

create function private.require_write_budget(
  p_operation text, p_limit integer, p_window interval, p_actor text default auth.uid()::text
) returns void
language plpgsql set search_path = '' as $$
declare
  wait_seconds integer;
begin
  if p_actor is null then raise insufficient_privilege using message = 'Sign in to continue.'; end if;
  wait_seconds := private.take_rate_limit(
    p_operation, sha256(convert_to(p_actor, 'UTF8')), p_limit, p_window
  );
  if wait_seconds > 0 then
    raise sqlstate 'PGRST' using
      message = jsonb_build_object('code', 'PT429', 'message', 'Too many requests.',
        'details', wait_seconds::text)::text,
      detail = jsonb_build_object('status', 429,
        'headers', jsonb_build_object('Retry-After', wait_seconds::text))::text;
  end if;
end $$;
revoke all on function private.take_rate_limit(text, bytea, integer, interval),
  private.require_write_budget(text, integer, interval, text)
  from public, anon, authenticated, service_role;

-- Only the Next.js server can spend these pre-authentication buckets. Auth
-- itself limits direct callers independently of this app-level check.
create function public.take_otp_rate_limit(p_operation text, p_email text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  subject bytea;
begin
  if p_email is null or length(p_email) > 254 then raise exception 'Invalid email'; end if;
  select extensions.hmac(convert_to(lower(btrim(p_email)), 'UTF8'), secret, 'sha256')
    into strict subject from private.otp_rate_key;
  case p_operation
    when 'otp_send' then return private.take_rate_limit(p_operation, subject, 12, interval '10 minutes');
    when 'otp_verify' then return private.take_rate_limit(p_operation, subject, 10, interval '5 minutes');
    else raise exception 'Invalid OTP operation';
  end case;
end $$;
revoke all on function public.take_otp_rate_limit(text, text) from public, anon, authenticated;
grant execute on function public.take_otp_rate_limit(text, text) to service_role;

-- Keep business rules and signatures intact. Both the app and direct RPC
-- callers enter through these wrappers, and the write and counter commit together.
alter function public.start_application(uuid) set schema private;
revoke all on function private.start_application(uuid)
  from public, anon, authenticated, service_role;
create function public.start_application(p_cycle_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_write_budget('application_start', 12, interval '10 minutes');
  return private.start_application(p_cycle_id);
end $$;
revoke all on function public.start_application(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.start_application(uuid) to authenticated;

alter function public.submit_application(uuid, integer, uuid) set schema private;
revoke all on function private.submit_application(uuid, integer, uuid)
  from public, anon, authenticated, service_role;
create function public.submit_application(p_id uuid, p_revision integer, p_resume_id uuid default null)
returns public.applications
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_write_budget('application_submit', 12, interval '10 minutes');
  return private.submit_application(p_id, p_revision, p_resume_id);
end $$;
revoke all on function public.submit_application(uuid, integer, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.submit_application(uuid, integer, uuid) to authenticated;

alter function public.save_application(uuid, integer, jsonb) set schema private;
revoke all on function private.save_application(uuid, integer, jsonb)
  from public, anon, authenticated, service_role;
create function public.save_application(p_id uuid, p_revision integer, p_data jsonb)
returns public.applications
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_write_budget('application_autosave', 40, interval '1 minute');
  return private.save_application(p_id, p_revision, p_data);
end $$;
revoke all on function public.save_application(uuid, integer, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.save_application(uuid, integer, jsonb) to authenticated;

alter function public.save_review(uuid, integer, jsonb, boolean) set schema private;
revoke all on function private.save_review(uuid, integer, jsonb, boolean)
  from public, anon, authenticated, service_role;
create function public.save_review(
  p_assignment_id uuid, p_revision integer, p_content jsonb, p_submit boolean default false
)
returns public.reviews
language plpgsql security definer set search_path = '' as $$
begin
  if p_submit then
    perform private.require_write_budget('evaluation_submit', 60, interval '5 minutes');
  else
    perform private.require_write_budget('evaluation_draft', 60, interval '1 minute');
  end if;
  return private.save_review(p_assignment_id, p_revision, p_content, p_submit);
end $$;
revoke all on function public.save_review(uuid, integer, jsonb, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.save_review(uuid, integer, jsonb, boolean) to authenticated;

alter function public.save_interview(uuid, integer, jsonb, boolean) set schema private;
revoke all on function private.save_interview(uuid, integer, jsonb, boolean)
  from public, anon, authenticated, service_role;
create function public.save_interview(
  p_assignment_id uuid, p_revision integer, p_content jsonb, p_submit boolean default false
)
returns public.interview_evaluations
language plpgsql security definer set search_path = '' as $$
begin
  if p_submit then
    perform private.require_write_budget('evaluation_submit', 60, interval '5 minutes');
  else
    perform private.require_write_budget('evaluation_draft', 60, interval '1 minute');
  end if;
  return private.save_interview(p_assignment_id, p_revision, p_content, p_submit);
end $$;
revoke all on function public.save_interview(uuid, integer, jsonb, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.save_interview(uuid, integer, jsonb, boolean) to authenticated;

alter function public.create_staff_invitation(uuid, text, text) set schema private;
revoke all on function private.create_staff_invitation(uuid, text, text)
  from public, anon, authenticated, service_role;
create function public.create_staff_invitation(p_organization_id uuid, p_email text, p_role text)
returns table (invitation_id uuid, token text)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_write_budget('invitation_create', 50, interval '1 hour');
  return query select * from private.create_staff_invitation(p_organization_id, p_email, p_role);
end $$;
revoke all on function public.create_staff_invitation(uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.create_staff_invitation(uuid, text, text) to authenticated;

alter function public.accept_staff_invitation(uuid, text) set schema private;
revoke all on function private.accept_staff_invitation(uuid, text)
  from public, anon, authenticated, service_role;
create function public.accept_staff_invitation(p_invitation_id uuid, p_token text)
returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_write_budget('invitation_accept', 12, interval '10 minutes');
  return private.accept_staff_invitation(p_invitation_id, p_token);
end $$;
revoke all on function public.accept_staff_invitation(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.accept_staff_invitation(uuid, text) to authenticated;

alter function public.post_discussion(uuid, uuid, text) set schema private;
revoke all on function private.post_discussion(uuid, uuid, text)
  from public, anon, authenticated, service_role;
create function public.post_discussion(p_application_id uuid, p_request_id uuid, p_body text)
returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_write_budget('discussion_post', 30, interval '1 minute');
  return private.post_discussion(p_application_id, p_request_id, p_body);
end $$;
revoke all on function public.post_discussion(uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.post_discussion(uuid, uuid, text) to authenticated;

alter function public.publish_cycle(uuid, integer) set schema private;
revoke all on function private.publish_cycle(uuid, integer)
  from public, anon, authenticated, service_role;
create function public.publish_cycle(p_id uuid, p_revision integer)
returns public.cycles
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_write_budget('publication', 12, interval '5 minutes');
  return private.publish_cycle(p_id, p_revision);
end $$;
revoke all on function public.publish_cycle(uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.publish_cycle(uuid, integer) to authenticated;

alter function public.publish_decisions(uuid, jsonb) set schema private;
revoke all on function private.publish_decisions(uuid, jsonb)
  from public, anon, authenticated, service_role;
create function public.publish_decisions(p_cycle_id uuid, p_selection jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_write_budget('publication', 12, interval '5 minutes');
  return private.publish_decisions(p_cycle_id, p_selection);
end $$;
revoke all on function public.publish_decisions(uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.publish_decisions(uuid, jsonb) to authenticated;

alter function public.retry_cycle_notification(uuid, uuid, uuid) set schema private;
revoke all on function private.retry_cycle_notification(uuid, uuid, uuid)
  from public, anon, authenticated, service_role;
create function public.retry_cycle_notification(p_org_id uuid, p_event_id uuid, p_cycle_id uuid default null)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_write_budget('notification_retry', 20, interval '5 minutes');
  return private.retry_cycle_notification(p_org_id, p_event_id, p_cycle_id);
end $$;
revoke all on function public.retry_cycle_notification(uuid, uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.retry_cycle_notification(uuid, uuid, uuid) to authenticated;

alter function public.retry_outbox_event(uuid) set schema private;
revoke all on function private.retry_outbox_event(uuid)
  from public, anon, authenticated, service_role;
create function public.retry_outbox_event(p_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  -- Staff reached this through the scoped RPC and already spent its budget.
  if auth.role() = 'service_role' then
    perform private.require_write_budget('operator_retry', 40, interval '5 minutes', 'service_role');
  end if;
  return private.retry_outbox_event(p_id);
end $$;
revoke all on function public.retry_outbox_event(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.retry_outbox_event(uuid) to service_role;

-- Spend the PDF budget only after checking the applicant owns a writable draft.
-- The service-only reservation remains the boundary before Storage is accessed.
create or replace function public.reserve_resume_upload(p_id uuid, p_applicant_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.applications where id = p_id and applicant_id = p_applicant_id
    and lifecycle = 'draft' for update;
  if not found then return false; end if;
  perform private.require_write_budget('resume_upload', 6, interval '10 minutes', p_applicant_id::text);
  insert into private.resume_upload_windows values (p_id, clock_timestamp() + interval '5 minutes')
    on conflict (application_id) do update set expires_at = excluded.expires_at;
  return true;
end $$;

notify pgrst, 'reload schema';
