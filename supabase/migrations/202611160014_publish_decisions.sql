create table public.published_decisions (
  application_id uuid not null references public.applications(id),
  version integer not null check (version > 0),
  draft_revision integer not null check (draft_revision > 0),
  outcome text not null check (outcome in ('accepted', 'waitlisted', 'rejected')),
  accepted_subteam text check (accepted_subteam is null or outcome = 'accepted'),
  applicant_message text not null check (
    char_length(applicant_message) <= 5000 and applicant_message ~ '[^[:space:]]'
  ),
  published_at timestamptz not null default clock_timestamp(),
  primary key (application_id, version),
  unique (application_id, draft_revision)
);

alter table public.published_decisions enable row level security;
revoke all on public.published_decisions from public, anon, authenticated;

alter table public.outbox_events
  add column decision_version integer,
  add foreign key (application_id, decision_version)
    references public.published_decisions(application_id, version),
  add unique (application_id, decision_version),
  add check ((kind = 'decision_published') = (decision_version is not null));

drop function public.preview_draft_decisions(uuid, text, text);

create function public.preview_draft_decisions(
  p_cycle_id uuid, p_outcome text default null, p_accepted_subteam text default null,
  p_application_ids uuid[] default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cycle public.cycles;
begin
  select * into cycle from public.cycles where id = p_cycle_id and state <> 'draft';
  if cycle.id is null or not private.is_staff(cycle.organization_id, true) then
    raise exception 'Decision preview unavailable';
  end if;

  return (
    with candidates as (
      select a.id as application_id, a.snapshot->>'preferred_name' as name,
        a.snapshot->>'email' as email,
        coalesce(p.version, 0) as published_version, p.draft_revision as published_draft_revision,
        d.revision, d.outcome, d.accepted_subteam, d.applicant_message,
        a.lifecycle = 'withdrawn' as withdrawn,
        case when a.lifecycle = 'withdrawn' then array['Application withdrawn.']
        else array_remove(array[
          case when w.discussion_unlocked_at is null
            or cardinality(w.contributing_review_ids) < cycle.required_review_count
            then 'Required screening reviews are incomplete.' end,
          case when (w.stage = 'interview' or (w.stage = 'decision_ready' and not w.interview_waived))
            and not exists (
              select 1 from public.interview_assignments i
              join public.interview_evaluations e on e.assignment_id = i.id
              where i.application_id = a.id and i.submitted_at is not null and e.status = 'submitted'
            ) then 'Required interview evaluation is incomplete.' end,
          case when w.stage is distinct from 'decision_ready'
            then 'Application must be marked decision-ready.' end,
          case when d.application_id is null then 'Draft decision is missing.'
            when d.applicant_message !~ '[^[:space:]]' then 'Applicant message is missing.' end
        ], null) end as errors
      from public.applications a
      left join public.application_workflow w on w.application_id = a.id
      left join public.draft_decisions d on d.application_id = a.id
      left join lateral (
        select version, draft_revision from public.published_decisions
        where application_id = a.id order by version desc limit 1
      ) p on true
      where (p_application_ids is null or a.id = any(p_application_ids))
        and a.cycle_id = cycle.id and a.applicant_id <> auth.uid() and a.lifecycle <> 'draft'
        and (d.application_id is not null or w.stage = 'decision_ready')
        and (p_outcome is null or d.outcome = p_outcome)
        and (p_accepted_subteam is null or d.accepted_subteam = p_accepted_subteam)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'application_id', application_id, 'name', name, 'email', email, 'revision', revision,
      'published_version', published_version, 'published_draft_revision', published_draft_revision,
      'outcome', outcome, 'accepted_subteam', accepted_subteam, 'errors', errors,
      'applicant_message', case when cardinality(errors) = 0 then applicant_message end,
      'withdrawn', withdrawn
    ) order by name, application_id), '[]'::jsonb)
    from candidates
  );
end $$;

-- The same readiness calculation serves the preview and the locked publication check.
create function public.publish_decisions(p_cycle_id uuid, p_selection jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  org_id uuid;
  selected_ids uuid[];
  selection_valid boolean;
  selected_count integer;
  published_count integer;
begin
  select organization_id into org_id from public.cycles where id = p_cycle_id and state <> 'draft';
  if org_id is null or not private.is_staff(org_id, true) then
    raise exception 'Decision publication unavailable';
  end if;

  if jsonb_typeof(p_selection) is distinct from 'array' then
    raise exception 'Invalid decision selection';
  end if;
  select array_agg(application_id), count(distinct application_id),
    bool_and(application_id is not null and revision is not null and revision > 0
      and published_version is not null and published_version >= 0)
  into selected_ids, selected_count, selection_valid
  from jsonb_to_recordset(p_selection) as s(application_id uuid, revision integer, published_version integer);
  if selection_valid is distinct from true or selected_count <> cardinality(selected_ids) then
    raise exception 'Invalid decision selection';
  end if;

  -- Follow the organization/application lock order used by draft and review writers.
  perform 1 from public.organizations where id = org_id for share;
  if not private.is_staff(org_id, true) then
    raise exception 'Decision publication unavailable';
  end if;
  perform 1 from public.applications
    where cycle_id = p_cycle_id and applicant_id <> auth.uid() and id = any(selected_ids)
    order by id for update;

  -- An already committed selection is a successful retry, even after a later correction.
  select count(*) into published_count
  from jsonb_to_recordset(p_selection) as s(application_id uuid, revision integer, published_version integer)
  join public.applications a on a.id = s.application_id
  join public.published_decisions p on p.application_id = a.id
    and p.draft_revision = s.revision and p.version - 1 = s.published_version
  where a.cycle_id = p_cycle_id and a.applicant_id <> auth.uid();
  if published_count = selected_count then
    return published_count;
  end if;

  with selection as (
    select * from jsonb_to_recordset(p_selection)
      as s(application_id uuid, revision integer, published_version integer)
  ), preview as (
    select * from jsonb_to_recordset(public.preview_draft_decisions(
      p_cycle_id, p_application_ids => selected_ids
    )) as r(application_id uuid, revision integer, published_version integer,
      published_draft_revision integer, outcome text, accepted_subteam text, applicant_message text,
      errors jsonb)
  ), published as (
    insert into public.published_decisions(
      application_id, version, draft_revision, outcome, accepted_subteam, applicant_message
    )
    select r.application_id, r.published_version + 1, r.revision, r.outcome,
      r.accepted_subteam, r.applicant_message
    from preview r join selection s on (
      s.application_id = r.application_id and s.revision = r.revision
      and s.published_version = r.published_version
    )
    where r.errors = '[]'::jsonb and r.revision > coalesce(r.published_draft_revision, 0)
    returning application_id, version, draft_revision
  ), queued as (
    insert into public.outbox_events(deduplication_key, application_id, kind, decision_version)
    select 'decision:' || application_id || ':' || version, application_id, 'decision_published', version
    from published
  )
  insert into public.audit_events(organization_id, cycle_id, application_id, actor_id, event, details)
  select org_id, p_cycle_id, application_id, auth.uid(), 'Decision published',
    jsonb_build_object('version', version, 'draft_revision', draft_revision)
  from published;

  get diagnostics published_count = row_count;
  if published_count <> selected_count then
    raise exception 'Revision conflict: the decision selection changed. Reload the preview before publishing.';
  end if;
  return published_count;
end $$;

create function public.own_published_decisions(p_application_id uuid default null)
returns table(application_id uuid, outcome text, accepted_subteam text, applicant_message text)
language sql stable security definer set search_path = '' as $$
  select a.id, p.outcome, p.accepted_subteam, p.applicant_message
  from public.applications a
  cross join lateral (
    select outcome, accepted_subteam, applicant_message
    from public.published_decisions
    where application_id = a.id order by version desc limit 1
  ) p
  where a.applicant_id = auth.uid() and (p_application_id is null or a.id = p_application_id);
$$;

revoke all on function public.preview_draft_decisions(uuid, text, text, uuid[]),
  public.publish_decisions(uuid, jsonb), public.own_published_decisions(uuid)
  from public, anon, authenticated;
grant execute on function public.preview_draft_decisions(uuid, text, text, uuid[]),
  public.publish_decisions(uuid, jsonb), public.own_published_decisions(uuid) to authenticated;
