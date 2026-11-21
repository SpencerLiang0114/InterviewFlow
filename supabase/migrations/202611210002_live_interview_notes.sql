-- Notes are shared independently of the interviewer's private rubric draft.
alter table public.interview_assignments
  add column spoken_notes jsonb not null default '{}'::jsonb,
  add column spoken_notes_revision integer not null default 0;
alter table public.interview_evaluations
  add column spoken_questions jsonb not null default '[]'::jsonb,
  add column spoken_notes jsonb not null default '{}'::jsonb;

create function public.save_interview_notes(p_assignment_id uuid, p_revision integer, p_questions_revision integer, p_notes jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare app public.applications; assignment public.interview_assignments; entry record;
begin
  app := private.lock_interview_application((select application_id from public.interview_assignments where id = p_assignment_id), false);
  select * into assignment from public.interview_assignments where id = p_assignment_id for update;
  if assignment.id is null or assignment.interviewer_id <> auth.uid() or assignment.state <> 'active'
    or assignment.submitted_at is not null or not exists (select 1 from public.application_workflow where application_id = app.id and stage = 'interview') then
    raise exception 'Interview unavailable';
  end if;
  if p_questions_revision is distinct from assignment.spoken_questions_revision then
    raise exception 'Revision conflict: reload the interview notes';
  end if;
  if jsonb_typeof(p_notes) is distinct from 'object' then raise exception 'Invalid interview notes'; end if;
  for entry in select * from jsonb_each(p_notes) loop
    if jsonb_typeof(entry.value) is distinct from 'string' or length(entry.value #>> '{}') > 10000
      or not exists (select 1 from jsonb_array_elements(assignment.spoken_questions) q where q->>'id' = entry.key) then
      raise exception 'Invalid interview notes';
    end if;
  end loop;
  -- Retrying an acknowledged-or-lost response is safe if the content is unchanged.
  if assignment.spoken_notes = p_notes then return assignment.spoken_notes_revision; end if;
  if p_revision is distinct from assignment.spoken_notes_revision then
    raise exception 'Revision conflict: reload the interview notes';
  end if;
  update public.interview_assignments set spoken_notes = p_notes, spoken_notes_revision = spoken_notes_revision + 1 where id = assignment.id;
  return assignment.spoken_notes_revision + 1;
end $$;
revoke all on function public.save_interview_notes(uuid,integer,integer,jsonb) from public, anon;
grant execute on function public.save_interview_notes(uuid,integer,integer,jsonb) to authenticated;

-- Prune removed questions; their notes can never drift to another prompt.
create function private.prune_interview_notes() returns trigger language plpgsql set search_path = '' as $$
begin
  select coalesce(jsonb_object_agg(n.key,n.value), '{}'::jsonb) into new.spoken_notes
    from jsonb_each(old.spoken_notes) n where exists
    (select 1 from jsonb_array_elements(new.spoken_questions) q where q->>'id' = n.key);
  if new.spoken_notes <> old.spoken_notes then new.spoken_notes_revision := old.spoken_notes_revision + 1; end if;
  return new;
end $$;
revoke all on function private.prune_interview_notes() from public, anon, authenticated;
create trigger prune_interview_notes before update of spoken_questions on public.interview_assignments
  for each row execute function private.prune_interview_notes();

-- Snapshot under the existing application lock, including for existing rubric-only callers.
create function private.snapshot_interview_notes() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'submitted' then
    select spoken_questions,spoken_notes into new.spoken_questions,new.spoken_notes
      from public.interview_assignments where id = new.assignment_id;
  end if;
  return new;
end $$;
revoke all on function private.snapshot_interview_notes() from public, anon, authenticated;
create trigger snapshot_interview_notes before insert or update on public.interview_evaluations
  for each row execute function private.snapshot_interview_notes();

create function public.save_interview_with_notes(p_assignment_id uuid, p_revision integer, p_content jsonb, p_submit boolean, p_notes_revision integer)
returns public.interview_evaluations language plpgsql security definer set search_path = '' as $$
declare assignment public.interview_assignments;
begin
  perform private.lock_interview_application((select application_id from public.interview_assignments where id = p_assignment_id), false);
  select * into assignment from public.interview_assignments where id = p_assignment_id;
  if assignment.interviewer_id is distinct from auth.uid() or p_notes_revision is distinct from assignment.spoken_notes_revision then
    raise exception 'Revision conflict: reload the interview notes';
  end if;
  return public.save_interview(p_assignment_id,p_revision,p_content,p_submit);
end $$;
revoke all on function public.save_interview_with_notes(uuid,integer,jsonb,boolean,integer) from public, anon;
grant execute on function public.save_interview_with_notes(uuid,integer,jsonb,boolean,integer) to authenticated;

-- Existing submitted evaluations predate the snapshot columns; preserve their frozen prompts.
alter table public.interview_evaluations disable trigger immutable_interview_evaluation;
update public.interview_evaluations e set spoken_questions = a.spoken_questions, spoken_notes = a.spoken_notes
  from public.interview_assignments a where a.id = e.assignment_id and e.status = 'submitted';
alter table public.interview_evaluations enable trigger immutable_interview_evaluation;
