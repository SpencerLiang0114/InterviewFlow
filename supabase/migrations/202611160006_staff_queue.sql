-- Return a bounded queue page or review rail in one snapshot. Existing RLS applies
-- to every table; the queue never reads the reviews table or submission answers.
create function public.staff_queue(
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
      c.required, r.assigned, r.completed, r.active_reviewers, r.my_assignment, r.my_completed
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
          'unlocked', o.unlocked, 'myCompleted', o.my_completed,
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

revoke all on function public.staff_queue(uuid, uuid, jsonb, boolean, integer, uuid) from public, anon;
grant execute on function public.staff_queue(uuid, uuid, jsonb, boolean, integer, uuid) to authenticated;
