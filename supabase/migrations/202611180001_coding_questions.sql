create table public.coding_questions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations,
  revision integer not null default 1,
  title text not null,
  prompt text not null,
  input_format text not null,
  output_format text not null,
  examples jsonb not null,
  private_cases jsonb not null
);
create index coding_question_bank on public.coding_questions(organization_id, title, id);

-- Copy the exact prompt and cases together once. Assignment erasure removes the copy.
create table public.interview_coding_questions (
  assignment_id uuid primary key references public.interview_assignments on delete cascade,
  question_id uuid not null references public.coding_questions,
  question_revision integer not null,
  title text not null,
  prompt text not null,
  input_format text not null,
  output_format text not null,
  examples jsonb not null,
  private_cases jsonb not null
);
create function private.freeze_coding_question() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Assigned coding questions are immutable';
end $$;
create trigger freeze_coding_question before update on public.interview_coding_questions
  for each row execute function private.freeze_coding_question();

alter table public.coding_questions enable row level security;
alter table public.interview_coding_questions enable row level security;
revoke all on public.coding_questions, public.interview_coding_questions from public, anon, authenticated;
grant select on public.coding_questions, public.interview_coding_questions to authenticated;
create policy team_question_bank on public.coding_questions for select to authenticated
  using (private.is_staff(organization_id));
create policy staff_assigned_question on public.interview_coding_questions for select to authenticated
  using (exists (select 1 from public.interview_assignments i where i.id = assignment_id));

create function private.valid_coding_cases(cases jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(cases) is distinct from 'array' then return false; end if;
  if jsonb_array_length(cases) not between 1 and 20 then return false; end if;
  return not exists (
    select 1 from jsonb_array_elements(cases) c where
      jsonb_typeof(c->'input') is distinct from 'string' or
      jsonb_typeof(c->'output') is distinct from 'string' or
      c <> jsonb_build_object('input', c->'input', 'output', c->'output') or
      length(c->>'input') > 4096 or length(c->>'output') > 4096
  );
end $$;

create function public.save_coding_question(
  p_org_id uuid, p_definition jsonb, p_question_id uuid default null, p_revision integer default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare question_id uuid; field text;
begin
  perform 1 from public.organizations where id = p_org_id for share;
  if not private.is_staff(p_org_id) then raise exception 'Question bank unavailable'; end if;
  foreach field in array array['title','prompt','input_format','output_format'] loop
    if jsonb_typeof(p_definition->field) is distinct from 'string' or
      length(btrim(p_definition->>field)) not between 1 and
        (case field when 'title' then 160 when 'prompt' then 8000 else 2000 end) then
      raise exception 'Invalid coding question title, prompt or format';
    end if;
  end loop;
  if not private.valid_coding_cases(p_definition->'examples') or
     not private.valid_coding_cases(p_definition->'private_cases') then
    raise exception 'Invalid coding question examples or private grading cases';
  end if;
  if p_question_id is null and p_revision is null then
    insert into public.coding_questions(organization_id,title,prompt,input_format,output_format,examples,private_cases)
      values(p_org_id,btrim(p_definition->>'title'),btrim(p_definition->>'prompt'),btrim(p_definition->>'input_format'),
        btrim(p_definition->>'output_format'),p_definition->'examples',p_definition->'private_cases')
      returning id into question_id;
  else
    update public.coding_questions set revision = revision + 1, title = btrim(p_definition->>'title'),
      prompt = btrim(p_definition->>'prompt'), input_format = btrim(p_definition->>'input_format'),
      output_format = btrim(p_definition->>'output_format'), examples = p_definition->'examples',
      private_cases = p_definition->'private_cases'
      where organization_id = p_org_id and id = p_question_id and revision = p_revision
      returning id into question_id;
    if not found then raise exception 'Revision conflict: reload the question bank and try again.'; end if;
  end if;
  return question_id;
end $$;

create function public.assign_coding_question(
  p_assignment_id uuid, p_question_id uuid default null, p_revision integer default null,
  p_new_question jsonb default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare app public.applications; app_id uuid;
begin
  select application_id into app_id from public.interview_assignments
    where id = p_assignment_id and interviewer_id = auth.uid();
  app := private.lock_interview_application(app_id, false);
  if not exists (select 1 from public.interview_assignments i
    join public.application_workflow w on w.application_id = i.application_id
    where i.id = p_assignment_id and i.interviewer_id = auth.uid() and i.state = 'active'
      and i.submitted_at is null and w.stage = 'interview') then
    raise exception 'Interview unavailable';
  end if;
  if exists (select 1 from public.interview_coding_questions where assignment_id = p_assignment_id) then
    raise exception 'Revision conflict: this interview already has a coding question.';
  end if;
  if p_new_question is not null then
    if p_question_id is not null or p_revision is not null then raise exception 'Choose one question'; end if;
    p_question_id := public.save_coding_question(app.organization_id, p_new_question);
    p_revision := 1;
  end if;
  insert into public.interview_coding_questions(assignment_id,question_id,question_revision,title,prompt,
    input_format,output_format,examples,private_cases)
    select p_assignment_id,q.id,q.revision,q.title,q.prompt,q.input_format,q.output_format,q.examples,q.private_cases
    from public.coding_questions q where q.id = p_question_id and q.organization_id = app.organization_id
      and q.revision = p_revision;
  if not found then raise exception 'Question unavailable at this revision. Reload the interview.'; end if;
  return app.id;
end $$;

-- The applicant projection is deliberately explicit, including the allowed example fields.
create function public.own_coding_question(p_application_id uuid)
returns table(assignment_id uuid, question_id uuid, question_revision integer, title text, prompt text,
  input_format text, output_format text, examples jsonb)
language sql stable security definer set search_path = '' as $$
  select i.id, q.question_id, q.question_revision, q.title, q.prompt, q.input_format, q.output_format, q.examples
    from public.applications a join public.application_workflow w on w.application_id = a.id
    join public.interview_assignments i on i.application_id = a.id
    join public.interview_coding_questions q on q.assignment_id = i.id
    where a.id = p_application_id and a.applicant_id = auth.uid() and a.lifecycle = 'submitted'
      and w.stage = 'interview' and i.state = 'active' and i.submitted_at is null;
$$;
revoke all on function private.valid_coding_cases(jsonb), private.freeze_coding_question(),
  public.save_coding_question(uuid,jsonb,uuid,integer), public.assign_coding_question(uuid,uuid,integer,jsonb),
  public.own_coding_question(uuid) from public, anon, authenticated;
grant execute on function public.save_coding_question(uuid,jsonb,uuid,integer),
  public.assign_coding_question(uuid,uuid,integer,jsonb), public.own_coding_question(uuid) to authenticated;
