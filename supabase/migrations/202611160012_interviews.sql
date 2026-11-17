create table public.interview_rubrics (
  cycle_id uuid primary key references public.cycles(id),
  definition jsonb not null
);

create table public.interview_assignments (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null,
  organization_id uuid not null,
  interviewer_id uuid not null,
  state text not null default 'active' check (state in ('active', 'recused', 'revoked')),
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  foreign key (application_id, organization_id) references public.applications(id, organization_id),
  foreign key (organization_id, interviewer_id) references public.memberships(organization_id, user_id),
  unique (application_id, interviewer_id)
);
create unique index one_active_interview on public.interview_assignments(application_id)
  where state = 'active';
create index interviewer_queue on public.interview_assignments(organization_id, interviewer_id, application_id)
  where state = 'active';

create table public.interview_evaluations (
  assignment_id uuid primary key references public.interview_assignments(id),
  revision integer not null,
  content jsonb not null,
  status text not null check (status in ('draft', 'submitted')),
  author_name text,
  updated_at timestamptz not null,
  check ((status = 'submitted') = (author_name is not null))
);

create trigger immutable_interview_evaluation before update or delete on public.interview_evaluations
  for each row execute function private.immutable_review();

create function private.freeze_interview_rubric() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'The interview rubric is frozen';
end $$;
create trigger freeze_interview_rubric before update or delete on public.interview_rubrics
  for each row execute function private.freeze_interview_rubric();

create or replace function private.staff_application(app uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.applications a where a.id = app and a.applicant_id <> auth.uid()
      and a.lifecycle = 'submitted' and private.is_staff(a.organization_id)
      and (private.is_staff(a.organization_id, true) or exists (
        select 1 from public.review_assignments r
        where r.application_id = a.id and r.reviewer_id = auth.uid() and r.state = 'active'
      ) or exists (
        select 1 from public.interview_assignments i
        where i.application_id = a.id and i.interviewer_id = auth.uid() and i.state = 'active'
      )));
$$;

alter table public.interview_rubrics enable row level security;
alter table public.interview_assignments enable row level security;
alter table public.interview_evaluations enable row level security;
revoke all on public.interview_rubrics, public.interview_assignments, public.interview_evaluations
  from public, anon, authenticated;
grant select on public.interview_rubrics, public.interview_assignments, public.interview_evaluations
  to authenticated;

create policy interview_rubric_read on public.interview_rubrics for select to authenticated using (
  exists (select 1 from public.cycles c where c.id = cycle_id and private.is_staff(c.organization_id))
);
create policy interview_assignment_read on public.interview_assignments for select to authenticated using (
  private.staff_application(application_id) and
    (private.is_staff(organization_id, true) or (interviewer_id = auth.uid() and state = 'active'))
);
create policy interview_evaluation_read on public.interview_evaluations for select to authenticated using (
  exists (select 1 from public.interview_assignments i where i.id = assignment_id
    and ((i.interviewer_id = auth.uid() and i.state = 'active') or
         (status = 'submitted' and private.is_staff(i.organization_id, true))))
);

-- Membership writes acquire an exclusive organization lock before this trigger.
create function private.revoke_member_interviews() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.interview_assignments set state = 'revoked'
    where organization_id = new.organization_id and interviewer_id = new.user_id and state = 'active';
  return new;
end $$;
create trigger revoke_member_interviews after update on public.memberships
  for each row when (old.active and not new.active) execute function private.revoke_member_interviews();

create function private.revoke_withdrawn_interviews() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.interview_assignments set state = 'revoked'
    where application_id = new.id and state = 'active';
  return new;
end $$;
create trigger revoke_withdrawn_interviews after update on public.applications
  for each row when (old.lifecycle <> 'withdrawn' and new.lifecycle = 'withdrawn')
  execute function private.revoke_withdrawn_interviews();

-- Serialize interview writes against withdrawal, other interview writes and membership changes.
create function private.lock_interview_application(p_application_id uuid, p_manage boolean)
returns public.applications
language plpgsql security definer set search_path = '' as $$
declare app public.applications;
begin
  select * into app from public.applications where id = p_application_id;
  if app.id is null or app.applicant_id = auth.uid()
    or not private.is_staff(app.organization_id, p_manage) then
    raise exception 'Interview unavailable';
  end if;
  perform 1 from public.organizations where id = app.organization_id for share;
  select * into app from public.applications where id = p_application_id for update;
  if app.lifecycle is distinct from 'submitted' or not private.is_staff(app.organization_id, p_manage)
    or not private.staff_application(app.id) then
    raise exception 'Interview unavailable';
  end if;
  return app;
end $$;

revoke all on function private.lock_interview_application(uuid, boolean) from public, anon, authenticated;

create function public.assign_interview(
  p_application_id uuid, p_interviewer_id uuid, p_rubric jsonb default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare app public.applications; work public.application_workflow; rubric jsonb; assignment_id uuid;
begin
  app := private.lock_interview_application(p_application_id, true);
  select * into work from public.application_workflow where application_id = app.id;
  if work.discussion_unlocked_at is null or work.stage not in ('deliberation', 'interview') then
    raise exception 'Complete screening before assigning an interview';
  end if;
  if exists (select 1 from public.interview_assignments
    where application_id = app.id and (state = 'active' or submitted_at is not null)) then
    raise exception 'Revision conflict: this application already has an interviewer.';
  end if;
  if app.applicant_id = p_interviewer_id or not exists (select 1 from public.memberships
    where organization_id = app.organization_id and user_id = p_interviewer_id and active)
    or exists (select 1 from public.interview_assignments
      where application_id = app.id and interviewer_id = p_interviewer_id) then
    raise exception 'Choose a different, active interviewer';
  end if;

  if p_rubric is not null then
    perform private.validate_cycle_definitions('[]', p_rubric);
    if jsonb_array_length(p_rubric) = 0 then
      raise exception 'Complete at least one interview criterion';
    end if;
    insert into public.interview_rubrics(cycle_id, definition) values (app.cycle_id, p_rubric)
      on conflict (cycle_id) do nothing;
  end if;
  select definition into rubric from public.interview_rubrics where cycle_id = app.cycle_id;
  if rubric is null then raise exception 'Complete the interview rubric'; end if;
  if p_rubric is not null and p_rubric <> rubric then
    raise exception 'Revision conflict: the interview rubric is frozen. Reload the application.';
  end if;

  insert into public.interview_assignments(application_id, organization_id, interviewer_id)
    values (app.id, app.organization_id, p_interviewer_id) returning id into assignment_id;
  update public.application_workflow set stage = 'interview' where application_id = app.id;
  insert into public.audit_events(organization_id, application_id, actor_id, event, details)
    values (app.organization_id, app.id, auth.uid(), 'Interview assigned',
      jsonb_build_object('assignment_id', assignment_id, 'interviewer_id', p_interviewer_id));
  return assignment_id;
end $$;

create function public.close_interview(p_assignment_id uuid, p_state text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare app public.applications; assignment public.interview_assignments;
begin
  if p_state is null or p_state not in ('recused', 'revoked') then
    raise exception 'Invalid interview assignment transition';
  end if;
  select * into assignment from public.interview_assignments where id = p_assignment_id;
  if p_state = 'recused' and assignment.interviewer_id is distinct from auth.uid() then
    raise exception 'Interview unavailable';
  end if;
  app := private.lock_interview_application(assignment.application_id, p_state = 'revoked');
  update public.interview_assignments set state = p_state
    where id = p_assignment_id and state = 'active' and submitted_at is null;
  if not found then raise exception 'Revision conflict: the interview is no longer editable.'; end if;
  insert into public.audit_events(organization_id, application_id, actor_id, event, details)
    values (app.organization_id, app.id, auth.uid(),
      case p_state when 'recused' then 'Interviewer recused' else 'Interview assignment revoked' end,
      jsonb_build_object('assignment_id', p_assignment_id));
  return app.id;
end $$;

create function public.save_interview(
  p_assignment_id uuid, p_revision integer, p_content jsonb, p_submit boolean default false
) returns public.interview_evaluations
language plpgsql security definer set search_path = '' as $$
declare
  app public.applications; assignment public.interview_assignments;
  evaluation public.interview_evaluations; rubric jsonb; saved_at timestamptz;
begin
  if p_revision is null or p_revision < 0 or p_submit is null then
    raise exception 'Invalid interview revision or submission flag';
  end if;
  select * into assignment from public.interview_assignments
    where id = p_assignment_id and interviewer_id = auth.uid();
  app := private.lock_interview_application(assignment.application_id, false);
  select * into assignment from public.interview_assignments where id = p_assignment_id;
  if assignment.state <> 'active' then raise exception 'Interview unavailable'; end if;

  select * into evaluation from public.interview_evaluations where assignment_id = assignment.id;
  if evaluation.status = 'submitted' then
    if p_submit and evaluation.content = p_content then return evaluation; end if;
    raise exception 'Submitted interviews are immutable';
  end if;
  if coalesce(evaluation.revision, 0) <> p_revision then
    raise exception 'Revision conflict: reload the saved evaluation.';
  end if;
  if not exists (select 1 from public.application_workflow
    where application_id = app.id and stage = 'interview') then raise exception 'Interview unavailable'; end if;
  select definition into rubric from public.interview_rubrics where cycle_id = app.cycle_id;
  if rubric is null then raise exception 'Interview rubric unavailable'; end if;
  perform private.validate_review(rubric, p_content, p_submit);
  saved_at := clock_timestamp();

  insert into public.interview_evaluations(assignment_id, revision, content, status, author_name, updated_at)
    values (assignment.id, p_revision + 1, p_content, case when p_submit then 'submitted' else 'draft' end,
      case when p_submit then (select display_name from public.memberships
        where organization_id = app.organization_id and user_id = auth.uid()) end, saved_at)
    on conflict (assignment_id) do update set
      revision = excluded.revision, content = excluded.content, status = excluded.status,
      author_name = excluded.author_name, updated_at = excluded.updated_at
    returning * into evaluation;

  if p_submit then
    update public.interview_assignments set submitted_at = saved_at where id = assignment.id;
    insert into public.audit_events(organization_id, application_id, actor_id, event, details)
      values (app.organization_id, app.id, auth.uid(), 'Interview evaluation submitted',
        jsonb_build_object('assignment_id', assignment.id));
  end if;
  return evaluation;
end $$;

create function public.complete_interview(p_application_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare app public.applications; stage text;
begin
  app := private.lock_interview_application(p_application_id, true);
  select w.stage into stage from public.application_workflow w where w.application_id = app.id;
  if stage = 'decision_ready' and exists (select 1 from public.interview_assignments
    where application_id = app.id and submitted_at is not null) then return; end if;
  if stage is distinct from 'interview' or not exists (select 1 from public.interview_assignments
    where application_id = app.id and submitted_at is not null) then
    raise exception 'Complete the interview evaluation before marking this application decision-ready';
  end if;
  update public.application_workflow set stage = 'decision_ready' where application_id = app.id;
  insert into public.audit_events(organization_id, application_id, actor_id, event)
    values (app.organization_id, app.id, auth.uid(), 'Application marked decision-ready');
end $$;

revoke all on function public.assign_interview(uuid, uuid, jsonb), public.close_interview(uuid, text),
  public.save_interview(uuid, integer, jsonb, boolean), public.complete_interview(uuid)
  from public, anon, authenticated;
grant execute on function public.assign_interview(uuid, uuid, jsonb), public.close_interview(uuid, text),
  public.save_interview(uuid, integer, jsonb, boolean), public.complete_interview(uuid) to authenticated;

-- Include interviews in My reviews while keeping the screening progress and counts independent.
create or replace function public.staff_queue(
  p_org_id uuid,
  p_cycle_id uuid,
  p_filters jsonb default '{}',
  p_my_reviews boolean default false,
  p_page integer default 1,
  p_application_id uuid default null
) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with scope as (
    select c.id, c.organization_id, c.required_review_count as required,
      m.role = 'reviewer' or coalesce(p_my_reviews, false) as my_reviews,
      50 as page_size
    from public.cycles c
    join public.memberships m on m.organization_id = c.organization_id
      and m.user_id = (select auth.uid()) and m.active
    where c.id = p_cycle_id and c.organization_id = p_org_id and c.state <> 'draft'
  ), scoped as materialized (
    select a.id, a.snapshot->>'preferred_name' as name, a.snapshot->'preferences' as preferences,
      a.submitted_at, coalesce(w.stage, 'screening') as stage,
      w.discussion_unlocked_at is not null as unlocked,
      c.required, r.assigned, r.completed, r.active_reviewers,
      r.my_assignment or i.id is not null as my_assignment,
      (r.my_assignment or i.id is not null)
        and (not r.my_assignment or r.my_completed)
        and (i.id is null or i.submitted_at is not null) as my_completed,
      i.id is not null and i.submitted_at is null as my_open_interview
    from scope c
    join public.applications a on a.cycle_id = c.id and a.organization_id = c.organization_id
    left join public.application_workflow w
      on w.application_id = a.id and w.organization_id = c.organization_id
    cross join lateral (
      select count(*) filter (where state = 'active' or completed_at is not null) as assigned,
        count(completed_at) as completed,
        array_agg(reviewer_id order by reviewer_id) filter (where state = 'active') as active_reviewers,
        count(*) filter (where state = 'active' and reviewer_id = (select auth.uid())) > 0 as my_assignment,
        count(completed_at) filter (where state = 'active' and reviewer_id = (select auth.uid())) > 0 as my_completed
      from public.review_assignments
      where application_id = a.id and organization_id = c.organization_id
    ) r
    left join public.interview_assignments i on i.application_id = a.id
      and i.interviewer_id = (select auth.uid()) and i.state = 'active'
    where a.lifecycle = 'submitted' and a.applicant_id <> (select auth.uid())
  ), queue as materialized (
    select s.*,
      s.assigned < s.required as unassigned,
      s.assigned = s.required and s.completed < s.required as awaiting,
      unlocked and stage = 'deliberation' as ready,
      stage = 'decision_ready' as pending
    from scoped s cross join scope c
    where not c.my_reviews or my_assignment
  ), ordered as materialized (
    select q.*,
      row_number() over (order by
        case p_filters->>'sort' when 'name' then lower(name) end,
        case p_filters->>'sort' when 'name' then name end,
        case p_filters->>'sort' when 'oldest' then submitted_at end,
        case when coalesce(p_filters->>'sort', '') not in ('oldest', 'name') then submitted_at end desc,
        id
      ) as position
    from queue q
    where case p_filters->>'view'
      when 'unassigned' then unassigned
      when 'awaiting' then awaiting
      when 'ready' then ready
      when 'pending' then pending
      else true
    end
      and strpos(lower(name), lower(coalesce(p_filters->>'q', ''))) > 0
      and (nullif(p_filters->>'subteam', '') is null or preferences ? (p_filters->>'subteam'))
      and (nullif(p_filters->>'stage', '') is null or stage = p_filters->>'stage')
      and (nullif(p_filters->>'reviewer', '') is null or exists (
        select 1 from unnest(active_reviewers) as r(id) where r.id::text = p_filters->>'reviewer'
      ))
      and case p_filters->>'completion'
        when 'complete' then completed = required
        when 'incomplete' then completed < required
        else true
      end
  ), current_app as (
    select s.*, o.position
    from scoped s left join ordered o using (id)
    where s.id = p_application_id
  ), matches as (
    select count(*) as total,
      count(*) filter (where my_assignment) as mine,
      count(*) filter (where my_completed) as done
    from ordered
  )
  select case when p_application_id is null then (
    select jsonb_build_object(
      'total', totals.total, 'myCompleted', totals.done,
      'views', jsonb_build_object(
        'all', totals.total, 'unassigned', totals.unassigned, 'awaiting', totals.awaiting,
        'ready', totals.ready, 'pending', totals.pending
      ),
      'filtered', m.total, 'page', p.page, 'pages', p.pages, 'pageSize', c.page_size,
      'continueId', case when c.my_reviews then (
        select id from ordered where not my_completed order by position limit 1
      ) end,
      'staff', (
        select coalesce(jsonb_agg(jsonb_build_object('id', member.user_id, 'name', member.display_name)
          order by member.display_name, member.user_id), '[]')
        from (
          select distinct unnest(q.active_reviewers) as id from queue q
        ) active
        join public.memberships member on member.organization_id = c.organization_id
          and member.user_id = active.id
      ),
      'rows', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', o.id, 'name', o.name, 'preferences', o.preferences, 'submittedAt', o.submitted_at,
          'stage', o.stage, 'completed', o.completed, 'required', o.required,
          'unlocked', o.unlocked, 'myCompleted', o.my_completed, 'myOpenInterview', o.my_open_interview,
          'reviewers', (
            select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', member.display_name)
              order by r.id), '[]')
            from unnest(o.active_reviewers) as r(id)
            join public.memberships member on member.organization_id = c.organization_id
              and member.user_id = r.id
          )
        ) order by o.position), '[]')
        from ordered o
        where o.position between (p.page - 1) * c.page_size + 1 and p.page * c.page_size
      )
    )
    from (
      select count(*) as total, count(*) filter (where my_completed) as done,
        count(*) filter (where unassigned) as unassigned, count(*) filter (where awaiting) as awaiting,
        count(*) filter (where ready) as ready, count(*) filter (where pending) as pending
      from queue
    ) totals
    cross join lateral (
      select least(greatest(p_page, 1), greatest(1, (m.total + c.page_size - 1) / c.page_size)) as page,
        greatest(1, (m.total + c.page_size - 1) / c.page_size) as pages
    ) p
  ) else (
    select jsonb_build_object(
      'row', jsonb_build_object('stage', a.stage, 'required', a.required, 'completed', a.completed),
      'position', coalesce(a.position, 1),
      'total', m.total + (a.position is null)::integer,
      'myAssigned', m.mine + (a.position is null and a.my_assignment)::integer,
      'myCompleted', m.done + (a.position is null and a.my_completed)::integer,
      'previousId', (select id from ordered where position = a.position - 1),
      'nextId', (select id from ordered where position = coalesce(a.position + 1, 1)),
      'nextReviewId', (
        select id from ordered where position > coalesce(a.position, 0) and my_assignment and not my_completed
        order by position limit 1
      ),
      'page', p.page,
      'rows', (
        select jsonb_agg(jsonb_build_object(
          'id', r.id, 'name', r.name, 'preference', r.preferences->>0,
          'myAssignment', r.my_assignment, 'myCompleted', r.my_completed
        ) order by r.position)
        from (
          select id, name, preferences, my_assignment, my_completed, position from ordered
          where case when a.position is null then position < c.page_size
            else position between (p.page - 1) * c.page_size + 1 and p.page * c.page_size
          end
          union all
          select a.id, a.name, a.preferences, a.my_assignment, a.my_completed, 0 where a.position is null
        ) r
      )
    )
    from current_app a
    cross join lateral (select (coalesce(a.position, 1) - 1) / c.page_size + 1 as page) p
  ) end
  from scope c cross join matches m;
$$;
