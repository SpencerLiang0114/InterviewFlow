alter table public.audit_events add column reference uuid not null default gen_random_uuid();
alter table public.audit_events add column entity_version integer;
create index audit_organization_activity on public.audit_events(organization_id, created_at desc, id desc)
  where application_id is null;

-- Reviewers read the scoped projection below. The legacy audit rows contain
-- internal metadata and sequential IDs and remain available to managers.
alter policy audit_read on public.audit_events using (
  private.is_staff(organization_id, true) and private.staff_application(application_id)
);

create function private.audit_entity_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  case new.event
    when 'Application submitted' then
      select revision into new.entity_version from public.applications where id = new.application_id;
    when 'Membership deactivated', 'Membership reactivated', 'Membership role changed' then
      select revision into new.entity_version from public.memberships
        where organization_id = new.organization_id and user_id = (new.details->>'user_id')::uuid;
    else null;
  end case;
  return new;
end $$;
create trigger audit_entity_version before insert on public.audit_events
  for each row execute function private.audit_entity_version();

-- The deliberation transition previously had a frozen workflow timestamp but
-- no audit row. The last contributing submission identifies the actor.
insert into public.audit_events(organization_id, application_id, actor_id, event, created_at)
select w.organization_id, w.application_id, r.reviewer_id, 'Screening completed', w.discussion_unlocked_at
from public.application_workflow w
cross join lateral (
  select reviewer_id from public.reviews where id = any(w.contributing_review_ids)
  order by submitted_at desc, id desc limit 1
) r
where w.discussion_unlocked_at is not null;

create function private.audit_screening_completed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_events(organization_id, application_id, actor_id, event, created_at)
    values (new.organization_id, new.application_id, auth.uid(), 'Screening completed', new.discussion_unlocked_at);
  return new;
end $$;
create trigger audit_screening_completed after update on public.application_workflow
  for each row when (old.discussion_unlocked_at is null and new.discussion_unlocked_at is not null)
  execute function private.audit_screening_completed();

create function private.audit_automatic_revocation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Explicit RPCs already audit their own updates. Nested updates originate
  -- from membership deactivation or application withdrawal.
  if pg_trigger_depth() > 1 then
    insert into public.audit_events(organization_id, application_id, actor_id, event, details)
      values (new.organization_id, new.application_id, auth.uid(),
        case when tg_table_name = 'review_assignments' then 'Screening assignment automatically revoked'
          else 'Interview assignment automatically revoked' end,
        jsonb_build_object('assignment_id', new.id));
  end if;
  return new;
end $$;
create trigger audit_automatic_screening_revocation after update of state on public.review_assignments
  for each row when (old.state = 'active' and new.state = 'revoked')
  execute function private.audit_automatic_revocation();
create trigger audit_automatic_interview_revocation after update of state on public.interview_assignments
  for each row when (old.state = 'active' and new.state = 'revoked')
  execute function private.audit_automatic_revocation();

create function public.activity_timeline(
  p_org_id uuid, p_application_id uuid default null, p_page integer default 1
) returns table (
  reference uuid, event text, occurred_at timestamptz, actor text,
  entity_type text, entity_id uuid, entity_name text, entity_version integer
)
language sql stable security definer set search_path = '' as $$
  with access as (
    select private.is_staff(p_org_id, true) as manager,
      private.staff_application(p_application_id) and exists (
        select 1 from public.applications where id = p_application_id and organization_id = p_org_id
      ) as application_access
  ), visible as (
    select e.*
    from public.audit_events e cross join access a
    where e.organization_id = p_org_id
      and case when p_application_id is null then
        a.manager and e.application_id is null and e.event in (
          'Cycle draft created', 'Cycle configuration changed', 'Organization profile changed',
          'Membership deactivated', 'Membership reactivated', 'Membership role changed',
          'Staff invitation created', 'Staff invitation revoked', 'Staff invitation accepted'
        )
      else
        a.application_access and e.application_id = p_application_id and e.event in (
          'Application submitted', 'Independent review submitted', 'Screening reviewer assigned',
          'Screening reviewer recused', 'Screening assignment revoked',
          'Screening assignment automatically revoked', 'Screening completed',
          'Interview assigned', 'Interviewer recused', 'Interview assignment revoked',
          'Interview assignment automatically revoked', 'Interview evaluation submitted',
          'Application marked decision-ready', 'Decision published'
        ) and (a.manager or e.event = 'Application submitted'
          or (e.actor_id = auth.uid() and e.event in (
            'Independent review submitted', 'Interview evaluation submitted',
            'Screening reviewer recused', 'Interviewer recused'
          ))
          or (e.event = 'Screening reviewer assigned' and e.details->>'reviewer_id' = auth.uid()::text)
          or (e.event = 'Interview assigned' and e.details->>'interviewer_id' = auth.uid()::text))
      end
    order by e.created_at desc, e.id desc
    limit 26 offset (greatest(coalesce(p_page, 1), 1)::bigint - 1) * 25
  )
  select e.reference,
    case when e.event = 'Cycle configuration changed' and e.details#>>'{before,state}' <> e.details#>>'{after,state}'
      then case e.details#>>'{after,state}'
        when 'open' then 'Cycle published' when 'closed' then 'Cycle closed'
        when 'archived' then 'Cycle archived' else e.event end
      else e.event end,
    e.created_at,
    case when e.event = 'Application submitted' then 'Applicant'
      when e.actor_id is null then 'System'
      else coalesce(actor_member.display_name, 'Staff member') end,
    case when e.details ? 'assignment_id' then 'Assignment'
      when e.event = 'Decision published' then 'Decision'
      when e.application_id is not null then 'Application'
      when e.cycle_id is not null then 'Cycle'
      when e.details ? 'user_id' then 'Membership'
      when e.details ? 'invitation_id' then 'Staff invitation'
      else 'Organization' end,
    coalesce((e.details->>'assignment_id')::uuid, e.application_id, e.cycle_id,
      (e.details->>'user_id')::uuid, (e.details->>'invitation_id')::uuid, e.organization_id),
    coalesce(c.title, subject_member.display_name),
    coalesce(e.entity_version, case
      when e.event = 'Decision published' then (e.details->>'version')::integer
      when e.event in ('Cycle draft created', 'Cycle configuration changed', 'Organization profile changed')
        then (e.details#>>'{after,revision}')::integer
    end)
  from visible e
  left join public.cycles c on c.id = e.cycle_id and c.organization_id = e.organization_id
    and e.application_id is null
  left join public.memberships actor_member on actor_member.organization_id = e.organization_id
    and actor_member.user_id = e.actor_id
  left join public.memberships subject_member on subject_member.organization_id = e.organization_id
    and subject_member.user_id = coalesce((e.details->>'user_id')::uuid,
      (e.details->>'reviewer_id')::uuid, (e.details->>'interviewer_id')::uuid)
  order by e.created_at desc, e.id desc;
$$;
revoke all on function public.activity_timeline(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.activity_timeline(uuid, uuid, integer) to authenticated;
revoke all on function private.audit_entity_version(), private.audit_screening_completed(),
  private.audit_automatic_revocation() from public, anon, authenticated;
