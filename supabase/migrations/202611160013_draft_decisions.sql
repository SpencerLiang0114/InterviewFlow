alter table public.application_workflow
  add column interview_waived boolean not null default false,
  add check (not interview_waived or stage = 'decision_ready');

create table public.draft_decisions (
  application_id uuid primary key references public.applications(id),
  revision integer not null check (revision > 0),
  outcome text not null check (outcome in ('accepted', 'waitlisted', 'rejected')),
  accepted_subteam text check (accepted_subteam is null or outcome = 'accepted'),
  internal_rationale text not null check (char_length(internal_rationale) <= 5000),
  applicant_message text not null check (char_length(applicant_message) <= 5000)
);

alter table public.draft_decisions enable row level security;
revoke all on public.draft_decisions from public, anon, authenticated;
grant select on public.draft_decisions to authenticated;

create policy draft_decision_read on public.draft_decisions for select to authenticated using (
  exists (select 1 from public.applications a where a.id = application_id
    and a.lifecycle = 'submitted' and a.applicant_id <> auth.uid()
    and private.is_staff(a.organization_id, true))
);

create function public.waive_interview(p_application_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare app public.applications; work public.application_workflow;
begin
  app := private.lock_interview_application(p_application_id, true);
  select * into work from public.application_workflow where application_id = app.id;
  if work.interview_waived then return; end if;

  if work.discussion_unlocked_at is null or cardinality(work.contributing_review_ids) <
    (select required_review_count from public.cycles where id = app.cycle_id) then
    raise exception 'Complete the required screening reviews first';
  end if;
  if work.stage is distinct from 'deliberation' or exists (
    select 1 from public.interview_assignments where application_id = app.id
  ) then
    raise exception 'An interview cannot be waived after it has been assigned';
  end if;

  update public.application_workflow set stage = 'decision_ready', interview_waived = true
    where application_id = app.id;
  insert into public.audit_events(organization_id, application_id, actor_id, event, details)
    values (app.organization_id, app.id, auth.uid(), 'Application marked decision-ready',
      jsonb_build_object('interview_waived', true));
end $$;

create function public.save_draft_decision(
  p_application_id uuid, p_revision integer, p_outcome text,
  p_internal_rationale text, p_applicant_message text, p_accepted_subteam text default null
) returns public.draft_decisions
language plpgsql security definer set search_path = '' as $$
declare app public.applications; decision public.draft_decisions;
begin
  app := private.lock_interview_application(p_application_id, true);
  select * into decision from public.draft_decisions where application_id = app.id;
  if p_revision is distinct from coalesce(decision.revision, 0) then
    raise exception 'Revision conflict: reload the saved decision.';
  end if;
  if p_outcome is null or p_outcome not in ('accepted', 'waitlisted', 'rejected') then
    raise exception 'Choose a decision outcome';
  end if;
  if p_accepted_subteam is not null and (p_outcome <> 'accepted' or not exists (
    select 1 from public.cycles c, jsonb_array_elements(c.subteams) s
      where c.id = app.cycle_id and s->>'id' = p_accepted_subteam
  )) then
    raise exception 'Choose a cycle subteam for an accepted decision';
  end if;
  if p_internal_rationale is null or p_applicant_message is null
    or greatest(char_length(p_internal_rationale), char_length(p_applicant_message)) > 5000 then
    raise exception 'Invalid decision text. Use at most 5,000 characters per field.';
  end if;

  insert into public.draft_decisions(
    application_id, revision, outcome, accepted_subteam, internal_rationale, applicant_message
  ) values (
    app.id, p_revision + 1, p_outcome, p_accepted_subteam, p_internal_rationale, p_applicant_message
  )
  on conflict (application_id) do update set
    revision = excluded.revision, outcome = excluded.outcome, accepted_subteam = excluded.accepted_subteam,
    internal_rationale = excluded.internal_rationale, applicant_message = excluded.applicant_message
  returning * into decision;
  return decision;
end $$;

create function public.preview_draft_decisions(
  p_cycle_id uuid, p_outcome text default null, p_accepted_subteam text default null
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
      where a.cycle_id = cycle.id and a.applicant_id <> auth.uid() and a.lifecycle <> 'draft'
        and (d.application_id is not null or w.stage = 'decision_ready')
        and (p_outcome is null or d.outcome = p_outcome)
        and (p_accepted_subteam is null or d.accepted_subteam = p_accepted_subteam)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'application_id', application_id, 'name', name, 'revision', revision,
      'outcome', outcome, 'accepted_subteam', accepted_subteam, 'errors', errors,
      'applicant_message', case when cardinality(errors) = 0 then applicant_message end,
      'withdrawn', withdrawn
    ) order by name, application_id), '[]'::jsonb)
    from candidates
  );
end $$;

revoke all on function public.waive_interview(uuid),
  public.save_draft_decision(uuid, integer, text, text, text, text),
  public.preview_draft_decisions(uuid, text, text) from public, anon, authenticated;
grant execute on function public.waive_interview(uuid),
  public.save_draft_decision(uuid, integer, text, text, text, text),
  public.preview_draft_decisions(uuid, text, text) to authenticated;
