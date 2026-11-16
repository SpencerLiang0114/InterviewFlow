create function public.preview_screening_assignments(
  p_org_id uuid, p_cycle_id uuid, p_application_ids uuid[]
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  required integer;
  snapshot jsonb;
begin
  if not private.is_staff(p_org_id, true) then
    raise exception 'Screening assignments unavailable';
  end if;
  select required_review_count into required from public.cycles
    where id = p_cycle_id and organization_id = p_org_id and state <> 'draft';
  if not found then raise exception 'Screening assignments unavailable'; end if;
  if p_application_ids is null or cardinality(p_application_ids) not between 1 and 50
    or cardinality(p_application_ids) <> (select count(distinct id) from unnest(p_application_ids) as ids(id)) then
    raise exception 'Choose between 1 and 50 distinct applications';
  end if;

  with workload as (
    select r.reviewer_id, count(*) as pending
    from public.applications a
    join public.review_assignments r on r.application_id = a.id
    where a.cycle_id = p_cycle_id and a.lifecycle = 'submitted'
      and r.state = 'active' and r.completed_at is null
    group by r.reviewer_id
  ), members as (
    select m.user_id as id, m.display_name as name, coalesce(w.pending, 0) as pending
    from public.memberships m
    left join workload w on w.reviewer_id = m.user_id
    where m.organization_id = p_org_id and m.active
  ), applications as (
    select a.id, a.snapshot->>'preferred_name' as name, a.submitted_at,
      required - assigned.occupied as missing,
      array(select m.id from members m
        where m.id <> a.applicant_id and not (m.id = any(assigned.prior_reviewers))
        order by m.id) as candidates
    from public.applications a
    join public.application_workflow w on w.application_id = a.id
    cross join lateral (
      select count(*) filter (where r.state = 'active' or r.completed_at is not null) as occupied,
        coalesce(array_agg(r.reviewer_id), '{}'::uuid[]) as prior_reviewers
      from public.review_assignments r where r.application_id = a.id
    ) assigned
    where a.id = any(p_application_ids) and a.cycle_id = p_cycle_id
      and a.lifecycle = 'submitted' and a.applicant_id <> auth.uid()
      and w.discussion_unlocked_at is null and assigned.occupied < required
  )
  select jsonb_build_object(
    'reviewers', (select coalesce(jsonb_agg(to_jsonb(m) order by m.id), '[]') from members m),
    'applications', (select coalesce(jsonb_agg(to_jsonb(a) - 'submitted_at'
      order by a.submitted_at, a.id), '[]') from applications a)
  ) into snapshot;

  return snapshot || jsonb_build_object('version', encode(sha256(convert_to(
    jsonb_build_array(p_org_id, p_cycle_id,
      array(select id from unnest(p_application_ids) as ids(id) order by id), snapshot)::text,
    'UTF8')), 'hex'));
end $$;

create function public.commit_screening_assignments(
  p_org_id uuid, p_cycle_id uuid, p_application_ids uuid[], p_version text, p_assignments jsonb
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  snapshot jsonb;
  inserted_count integer;
begin
  if not private.is_staff(p_org_id, true) then
    raise exception 'Screening assignments unavailable';
  end if;
  if p_application_ids is null or cardinality(p_application_ids) not between 1 and 50
    or jsonb_typeof(p_assignments) is distinct from 'array' then
    raise exception 'Invalid screening assignments';
  end if;
  if jsonb_array_length(p_assignments) not between 1 and 400 then
    raise exception 'Invalid screening assignments';
  end if;

  -- Match membership and review mutations: organization first, then applications in ID order.
  -- NO KEY UPDATE also serializes assignment commits while allowing foreign key checks.
  perform 1 from public.organizations where id = p_org_id for no key update;
  perform 1 from public.applications where id = any(p_application_ids)
    and organization_id = p_org_id and cycle_id = p_cycle_id order by id for update;

  snapshot := public.preview_screening_assignments(p_org_id, p_cycle_id, p_application_ids);
  if p_version is distinct from snapshot->>'version' then
    raise exception 'Revision conflict: screening assignments changed. Refresh the preview and try again.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_assignments) as proposed(application_id uuid, reviewer_id uuid)
    left join jsonb_to_recordset(snapshot->'applications') as a(id uuid, missing integer, candidates uuid[])
      on a.id = proposed.application_id
    group by proposed.application_id, a.id, a.missing, a.candidates
    having a.id is null or count(*) > a.missing
      or count(*) <> count(distinct proposed.reviewer_id)
      or not bool_and(proposed.reviewer_id = any(a.candidates))
  ) then
    raise exception 'Invalid screening assignments: choose distinct eligible reviewers for missing slots';
  end if;

  with inserted as (
    insert into public.review_assignments(organization_id, application_id, reviewer_id)
    select p_org_id, proposed.application_id, proposed.reviewer_id
    from jsonb_to_recordset(p_assignments) as proposed(application_id uuid, reviewer_id uuid)
    order by proposed.application_id, proposed.reviewer_id
    returning id, application_id, reviewer_id
  )
  insert into public.audit_events(organization_id, application_id, actor_id, event, details)
  select p_org_id, application_id, auth.uid(), 'Screening reviewer assigned',
    jsonb_build_object('assignment_id', id, 'reviewer_id', reviewer_id, 'cycle_id', p_cycle_id)
  from inserted;
  get diagnostics inserted_count = row_count;
  return inserted_count;
end $$;

revoke all on function public.preview_screening_assignments(uuid, uuid, uuid[]),
  public.commit_screening_assignments(uuid, uuid, uuid[], text, jsonb) from public, anon, authenticated;
grant execute on function public.preview_screening_assignments(uuid, uuid, uuid[]),
  public.commit_screening_assignments(uuid, uuid, uuid[], text, jsonb) to authenticated;
