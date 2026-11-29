-- Spoken prompts belong to the assignment, independently of coding exercises.
alter table public.interview_assignments
  add column spoken_questions jsonb not null default '[]'::jsonb,
  add column spoken_questions_revision integer not null default 0;

create function public.save_spoken_questions(p_assignment_id uuid, p_revision integer, p_questions jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  app public.applications;
  assignment public.interview_assignments;
  q jsonb;
  ids text[] := '{}';
begin
  app := private.lock_interview_application((select application_id from public.interview_assignments where id = p_assignment_id), false);
  select * into assignment from public.interview_assignments where id = p_assignment_id for update;
  if assignment.id is null or assignment.interviewer_id <> auth.uid()
    or assignment.state <> 'active' or assignment.submitted_at is not null
    or not exists (select 1 from public.application_workflow where application_id = app.id and stage = 'interview') or app.lifecycle <> 'submitted'
    or not private.is_staff(assignment.organization_id) then
    raise exception 'Spoken questions unavailable';
  end if;
  if p_revision is distinct from assignment.spoken_questions_revision then
    raise exception 'Revision conflict: reload the interview';
  end if;
  if jsonb_typeof(p_questions) is distinct from 'array' or jsonb_array_length(p_questions) > 20 then
    raise exception 'Invalid spoken questions';
  end if;
  for q in select value from jsonb_array_elements(p_questions) loop
    if jsonb_typeof(q) is distinct from 'object' or not q ?& array['id','label','hint']
      or q - array['id','label','hint'] <> '{}'::jsonb
      or jsonb_typeof(q->'id') is distinct from 'string' or length(q->>'id') > 80
      or q->>'id' !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
      or q->>'id' = any(ids)
      or not private.valid_definition_text(q->'label',200)
      or not private.valid_definition_text(q->'hint',1000,false) then
      raise exception 'Invalid spoken question';
    end if;
    ids := array_append(ids,q->>'id');
  end loop;
  update public.interview_assignments set spoken_questions = p_questions,
    spoken_questions_revision = spoken_questions_revision + 1 where id = assignment.id;
  return assignment.spoken_questions_revision + 1;
end $$;
revoke all on function public.save_spoken_questions(uuid,integer,jsonb) from public, anon;
grant execute on function public.save_spoken_questions(uuid,integer,jsonb) to authenticated;
