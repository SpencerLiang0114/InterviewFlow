alter table public.outbox_events
  drop constraint outbox_events_status_check,
  drop constraint outbox_events_check5,
  add column provider_email_id uuid unique;
alter table public.outbox_events rename column delivered_at to accepted_at;
update public.outbox_events set status = 'accepted' where status = 'delivered';
alter table public.outbox_events
  add constraint outbox_events_status_check
    check (status in ('pending', 'processing', 'accepted', 'failed', 'cancelled')),
  add constraint outbox_events_acceptance_check
    check ((status = 'accepted') = (accepted_at is not null)),
  add constraint outbox_events_provider_email_check
    check (provider_email_id is null or status = 'accepted');

drop function public.finish_outbox_delivery(uuid, uuid, text);
create function public.finish_outbox_delivery(
  p_id uuid, p_lease_token uuid, p_result text, p_provider_email_id uuid default null
) returns text
language plpgsql security definer set search_path = '' as $$
declare result_status text;
begin
  if p_result is null or p_result not in (
    'accepted', 'provider_rejected', 'provider_rate_limited', 'provider_result_unknown'
  ) or (p_provider_email_id is not null and p_result <> 'accepted') then
    raise exception 'Invalid notification delivery result';
  end if;

  update public.outbox_events e set
    status = case when p_result = 'accepted' then 'accepted'
      when attempt_count = 5 then 'failed' else 'pending' end,
    accepted_at = case when p_result = 'accepted' then clock_timestamp() end,
    provider_email_id = p_provider_email_id,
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

-- Webhooks can arrive before the worker commits acceptance. Retain only the fields
-- needed to correlate, order, and deduplicate them. The raw payload is never stored.
create table private.resend_delivery_events (
  event_id text primary key check (length(event_id) between 1 and 255),
  provider_email_id uuid not null,
  outcome text not null check (outcome in ('delivered', 'bounced', 'failed', 'suppressed')),
  occurred_at timestamptz not null
);
create index resend_delivery_by_email on private.resend_delivery_events
  (provider_email_id, occurred_at desc);
revoke all on private.resend_delivery_events from public, anon, authenticated, service_role;

create function public.record_resend_delivery(
  p_event_id text, p_provider_email_id uuid, p_outcome text, p_occurred_at timestamptz
) returns void
language sql security definer set search_path = '' as $$
  insert into private.resend_delivery_events (event_id, provider_email_id, outcome, occurred_at)
    values (p_event_id, p_provider_email_id, p_outcome, p_occurred_at)
    on conflict (event_id) do nothing;
$$;

create function public.list_notification_status(
  p_org_id uuid, p_cycle_id uuid default null, p_page integer default 1
) returns table (
  id uuid, kind text, recipient text, decision_version integer, status text,
  failure_summary text, can_retry boolean
)
language sql stable security definer set search_path = '' as $$
  with scoped as (
    select e.*, i.role as invitation_role, i.accepted_at as redeemed_at, i.revoked_at,
      i.expires_at, a.lifecycle, a.applicant_id,
      d.outcome
    from public.outbox_events e
    left join public.applications a on a.id = e.application_id
    left join public.staff_invitations i on i.id = e.invitation_id
    left join lateral (
      select delivery.outcome
      from private.resend_delivery_events delivery
      where delivery.provider_email_id = e.provider_email_id
      order by delivery.occurred_at desc, (delivery.outcome = 'delivered'), delivery.event_id
      limit 1
    ) d on true
    where private.is_staff(p_org_id, true) and (
      (p_cycle_id is null and i.organization_id = p_org_id)
      or (a.cycle_id = p_cycle_id and a.organization_id = p_org_id)
    )
    order by e.created_at desc, e.id
    limit 51 offset ((greatest(p_page, 1)::bigint - 1) * 50)
  )
  select e.id, e.kind, e.recipient, e.decision_version,
    case when e.outcome = 'failed' then 'delivery_failed' else coalesce(e.outcome, e.status) end,
    case when e.status = 'failed' then e.failure_summary end,
    e.status = 'failed'
      and (e.uncertain_since is null or e.uncertain_since > statement_timestamp() - interval '23 hours')
      and case when e.invitation_id is not null then
        e.redeemed_at is null and e.revoked_at is null and e.expires_at > statement_timestamp()
        and (e.invitation_role = 'reviewer' or exists (
          select 1 from public.memberships m where m.organization_id = p_org_id
            and m.user_id = auth.uid() and m.active and m.role = 'owner'
        ))
      else e.lifecycle = 'submitted' and exists (
        select 1 from auth.users u where u.id = e.applicant_id
          and u.email_confirmed_at is not null and lower(u.email) = lower(e.recipient)
      ) end
  from scoped e
  order by e.created_at desc, e.id;
$$;

create function public.retry_cycle_notification(
  p_org_id uuid, p_event_id uuid, p_cycle_id uuid default null
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  -- Serialize the authorization check with membership and invitation changes.
  perform 1 from public.organizations where id = p_org_id and private.is_staff(id, true) for update;
  if not found or not private.is_staff(p_org_id, true) then return false; end if;

  if not exists (
    select 1 from public.outbox_events e
    left join public.applications a on a.id = e.application_id
    left join public.staff_invitations i on i.id = e.invitation_id
    where e.id = p_event_id and (
      (a.organization_id = p_org_id and a.cycle_id = p_cycle_id)
      or (p_cycle_id is null and i.organization_id = p_org_id and (
        i.role = 'reviewer' or exists (
          select 1 from public.memberships m where m.organization_id = p_org_id
            and m.user_id = auth.uid() and m.active and m.role = 'owner'
        )
      ))
    )
  ) then return false; end if;

  return public.retry_outbox_event(p_event_id);
end $$;

revoke all on function public.finish_outbox_delivery(uuid, uuid, text, uuid),
  public.record_resend_delivery(text, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.finish_outbox_delivery(uuid, uuid, text, uuid),
  public.record_resend_delivery(text, uuid, text, timestamptz) to service_role;

revoke all on function public.list_notification_status(uuid, uuid, integer),
  public.retry_cycle_notification(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_notification_status(uuid, uuid, integer),
  public.retry_cycle_notification(uuid, uuid, uuid) to authenticated;
