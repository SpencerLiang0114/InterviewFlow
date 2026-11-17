alter table public.outbox_events
  add column recipient text,
  add column status text not null default 'pending'
    check (status in ('pending', 'processing', 'delivered', 'failed', 'cancelled')),
  add column attempt_count integer not null default 0 check (attempt_count between 0 and 5),
  add column next_attempt_at timestamptz default clock_timestamp(),
  add column lease_token uuid,
  add column lease_expires_at timestamptz,
  add column dispatch_started_at timestamptz,
  add column uncertain_since timestamptz,
  add column delivered_at timestamptz,
  add column failure_summary text check (failure_summary in (
    'provider_rejected', 'provider_rate_limited', 'provider_result_unknown',
    'lease_expired', 'deduplication_window_expired', 'source_unavailable'
  )),
  add check ((status = 'pending') = (next_attempt_at is not null)),
  add check ((status = 'processing') = (lease_token is not null)),
  add check ((status = 'processing') = (lease_expires_at is not null)),
  add check (dispatch_started_at is null or status = 'processing'),
  add check ((status = 'delivered') = (delivered_at is not null)),
  add check (kind in ('application_receipt', 'staff_invitation', 'decision_published')),
  drop constraint outbox_events_application_id_fkey,
  drop constraint outbox_events_invitation_id_fkey,
  drop constraint outbox_events_application_id_decision_version_fkey,
  add foreign key (application_id) references public.applications(id) on delete cascade,
  add foreign key (invitation_id) references public.staff_invitations(id) on delete cascade,
  add foreign key (application_id, decision_version)
    references public.published_decisions(application_id, version) on delete cascade;

update public.outbox_events e set recipient = a.snapshot->>'email'
  from public.applications a where a.id = e.application_id;
update public.outbox_events e set recipient = i.email
  from public.staff_invitations i where i.id = e.invitation_id;
update public.outbox_events e set status = 'cancelled', failure_summary = 'source_unavailable',
  next_attempt_at = null
  where exists (select 1 from public.published_decisions d
    where d.application_id = e.application_id and d.version > e.decision_version);
alter table public.outbox_events alter column recipient set not null;
revoke all on public.outbox_events from public, anon, authenticated, service_role;

create index outbox_due on public.outbox_events ((coalesce(lease_expires_at, next_attempt_at)), id)
  where status in ('pending', 'processing');
create unique index outbox_invitation on public.outbox_events (invitation_id)
  where invitation_id is not null;
create unique index outbox_receipt on public.outbox_events (application_id)
  where kind = 'application_receipt';

create function private.prepare_outbox_insert() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.kind = 'staff_invitation' then
    select email into new.recipient from public.staff_invitations where id = new.invitation_id;
  else
    select snapshot->>'email' into new.recipient from public.applications where id = new.application_id;
  end if;
  if new.kind = 'decision_published' then
    update public.outbox_events
      set status = 'cancelled', failure_summary = 'source_unavailable', next_attempt_at = null,
        uncertain_since = coalesce(uncertain_since, dispatch_started_at),
        dispatch_started_at = null, lease_token = null, lease_expires_at = null
      where application_id = new.application_id and decision_version < new.decision_version
        and status in ('pending', 'processing', 'failed');
  end if;
  return new;
end $$;
create trigger prepare_outbox_insert before insert on public.outbox_events
  for each row execute function private.prepare_outbox_insert();

-- A separate deterministic token lets the worker send existing invitations
-- while the original copy-link token remains hash-only.
create table private.outbox_invitation_secret (
  secret bytea primary key
);
revoke all on private.outbox_invitation_secret from public, anon, authenticated, service_role;
insert into private.outbox_invitation_secret values (extensions.gen_random_bytes(32));

create function private.outbox_invitation_token(p_id uuid) returns text
language sql stable set search_path = '' as $$
  select encode(extensions.hmac(uuid_send(p_id), secret, 'sha256'), 'hex')
    from private.outbox_invitation_secret;
$$;

-- Lock source rows before changing the outbox row, matching publication and deletion order.
create function private.outbox_source_active(e public.outbox_events) returns boolean
language plpgsql set search_path = '' as $$
declare
  i public.staff_invitations;
  applicant uuid;
begin
  if e.kind = 'staff_invitation' then
    select * into i from public.staff_invitations where id = e.invitation_id for share;
    return found and i.accepted_at is null and i.revoked_at is null
      and i.expires_at > clock_timestamp() and i.email = e.recipient;
  end if;

  select applicant_id into applicant from public.applications
    where id = e.application_id and lifecycle = 'submitted' for share;
  if not found then return false; end if;
  perform 1 from auth.users where id = applicant and email_confirmed_at is not null
    and lower(email) = lower(e.recipient) for share;
  if not found then return false; end if;
  if e.kind = 'application_receipt' then return true; end if;

  perform 1 from public.published_decisions
    where application_id = e.application_id and version = e.decision_version for share;
  return found and not exists (select 1 from public.published_decisions
    where application_id = e.application_id and version > e.decision_version);
end $$;

create function public.claim_outbox_event()
returns table (id uuid, lease_token uuid)
language sql security definer set search_path = '' as $$
  with candidate as (
    select e.id, e.attempt_count, coalesce(e.uncertain_since, e.dispatch_started_at) as uncertainty
    from public.outbox_events e
    where e.status in ('pending', 'processing')
      and coalesce(e.lease_expires_at, e.next_attempt_at) <= statement_timestamp()
    order by coalesce(e.lease_expires_at, e.next_attempt_at), e.id
    for update skip locked limit 1
  ), claim as (
    select c.*, case when c.uncertainty <= statement_timestamp() - interval '23 hours'
        then 'deduplication_window_expired'
      when c.attempt_count = 5 then 'lease_expired' end as final_failure
    from candidate c
  )
  update public.outbox_events e set
    status = case when c.final_failure is null then 'processing' else 'failed' end,
    attempt_count = e.attempt_count + case when c.final_failure is null then 1 else 0 end,
    next_attempt_at = null,
    lease_token = case when c.final_failure is null then gen_random_uuid() end,
    lease_expires_at = case when c.final_failure is null then clock_timestamp() + interval '1 minute' end,
    uncertain_since = c.uncertainty,
    dispatch_started_at = null,
    failure_summary = coalesce(c.final_failure, e.failure_summary)
  from claim c where e.id = c.id
  returning e.id, e.lease_token;
$$;

create function public.prepare_outbox_delivery(p_id uuid, p_lease_token uuid)
returns table (kind text, recipient text, application_id uuid, invitation_id uuid, invitation_token text)
language plpgsql security definer set search_path = '' as $$
declare
  e public.outbox_events;
  failure text;
begin
  select * into e from public.outbox_events where id = p_id and lease_token = p_lease_token
    and lease_expires_at > clock_timestamp() and dispatch_started_at is null;
  if not found then return; end if;

  if not private.outbox_source_active(e) then
    failure := 'source_unavailable';
  elsif e.uncertain_since <= clock_timestamp() - interval '23 hours' then
    failure := 'deduplication_window_expired';
  end if;

  if failure is not null then
    update public.outbox_events o set status = case when failure = 'source_unavailable'
        then 'cancelled' else 'failed' end,
      lease_token = null, lease_expires_at = null, failure_summary = failure
      where o.id = p_id and o.lease_token = p_lease_token and o.lease_expires_at > clock_timestamp()
        and o.dispatch_started_at is null;
    return;
  end if;

  -- Reserve this dispatch once and leave enough lease time for the bounded provider request.
  update public.outbox_events o set dispatch_started_at = clock_timestamp(),
    lease_expires_at = clock_timestamp() + interval '1 minute'
    where o.id = p_id and o.lease_token = p_lease_token and o.lease_expires_at > clock_timestamp()
      and o.dispatch_started_at is null;
  if found then
    return query select e.kind, e.recipient, e.application_id, e.invitation_id,
      case when e.kind = 'staff_invitation' then private.outbox_invitation_token(e.invitation_id) end;
  end if;
end $$;

create function public.finish_outbox_delivery(p_id uuid, p_lease_token uuid, p_result text)
returns text
language plpgsql security definer set search_path = '' as $$
declare result_status text;
begin
  if p_result is null or p_result not in (
    'accepted', 'provider_rejected', 'provider_rate_limited', 'provider_result_unknown'
  ) then raise exception 'Invalid notification delivery result'; end if;

  update public.outbox_events e set
    status = case when p_result = 'accepted' then 'delivered'
      when attempt_count = 5 then 'failed' else 'pending' end,
    delivered_at = case when p_result = 'accepted' then clock_timestamp() end,
    next_attempt_at = case when p_result <> 'accepted' and attempt_count < 5
      then clock_timestamp() + interval '1 minute' * (1 << (attempt_count - 1)) end,
    uncertain_since = case when p_result = 'provider_result_unknown'
      then coalesce(uncertain_since, dispatch_started_at)
      when p_result <> 'accepted' then uncertain_since end,
    dispatch_started_at = null, lease_token = null, lease_expires_at = null,
    failure_summary = case when p_result <> 'accepted' then p_result end
    where id = p_id and lease_token = p_lease_token and lease_expires_at > clock_timestamp()
      and dispatch_started_at is not null
    returning status into result_status;
  return result_status;
end $$;

create function public.retry_outbox_event(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare e public.outbox_events;
begin
  select * into e from public.outbox_events where id = p_id and status = 'failed'
    and (uncertain_since is null or uncertain_since > clock_timestamp() - interval '23 hours');
  if not found or not private.outbox_source_active(e) then return false; end if;
  update public.outbox_events set status = 'pending', attempt_count = 0, next_attempt_at = clock_timestamp()
    where id = p_id and status = 'failed'
      and (uncertain_since is null or uncertain_since > clock_timestamp() - interval '23 hours');
  return found;
end $$;

revoke all on function private.prepare_outbox_insert(), private.outbox_invitation_token(uuid),
  private.outbox_source_active(public.outbox_events) from public, anon, authenticated, service_role;
revoke all on function public.claim_outbox_event(), public.prepare_outbox_delivery(uuid, uuid),
  public.finish_outbox_delivery(uuid, uuid, text), public.retry_outbox_event(uuid)
  from public, anon, authenticated;
grant execute on function public.claim_outbox_event(), public.prepare_outbox_delivery(uuid, uuid),
  public.finish_outbox_delivery(uuid, uuid, text), public.retry_outbox_event(uuid) to service_role;

create or replace function public.accept_staff_invitation(p_invitation_id uuid,p_token text)
returns uuid
language plpgsql security definer set search_path='' as $$
declare
  intended_user uuid := auth.uid();
  verified_email text;
  invitation public.staff_invitations;
  org uuid;
  accepted_time timestamptz;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'This invitation link is invalid.';
  end if;
  select organization_id into org from public.staff_invitations
    where id=p_invitation_id and (token_hash=sha256(convert_to(p_token,'UTF8'))
      or p_token=private.outbox_invitation_token(id));
  if not found then raise exception 'This invitation link is invalid.'; end if;

  -- Application entry, membership changes, and invitation writes share this lock.
  perform 1 from public.organizations where id=org for update;
  select lower(email) into verified_email from auth.users
    where id=intended_user and email_confirmed_at is not null for share;
  if verified_email is null then raise exception 'Sign in with a verified email to accept this invitation.'; end if;

  select * into invitation from public.staff_invitations
    where id=p_invitation_id and (token_hash=sha256(convert_to(p_token,'UTF8'))
      or p_token=private.outbox_invitation_token(id));
  if not found then raise exception 'This invitation link is invalid.'; end if;
  if invitation.email<>verified_email then
    raise exception 'This invitation was sent to a different email address.';
  end if;
  if invitation.accepted_at is not null then raise exception 'This invitation has already been accepted.'; end if;
  if invitation.revoked_at is not null then raise exception 'This invitation was revoked. Ask your team for a new link.'; end if;
  accepted_time := clock_timestamp();
  if invitation.expires_at<=accepted_time then raise exception 'This invitation has expired. Ask your team for a new link.'; end if;
  if exists(select 1 from public.memberships where organization_id=org and user_id=intended_user) then
    raise exception 'You already have a membership in this team. Ask an owner or lead if your access needs to change.';
  end if;

  -- The membership trigger checks for a current application under the same lock.
  insert into public.memberships(organization_id,user_id,role,display_name)
    values(org,intended_user,invitation.role,
      coalesce((select nullif(btrim(preferred_name),'') from public.profiles where id=intended_user),
        split_part(verified_email,'@',1)));
  update public.staff_invitations set accepted_at=accepted_time where id=invitation.id;
  insert into public.audit_events(organization_id,actor_id,event,details)
    values(org,intended_user,'Staff invitation accepted',
      jsonb_build_object('invitation_id',invitation.id,'role',invitation.role));
  return org;
end $$;
