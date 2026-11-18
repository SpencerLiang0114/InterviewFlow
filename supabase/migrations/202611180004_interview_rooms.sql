-- Existing snapshots were already visible. New snapshots wait for staff release.
alter table public.interview_assignments add column joined_at timestamptz;
alter table public.coding_questions
  add column starter_code text not null default '' check (octet_length(starter_code) <= 65536),
  add column driver_code text not null default '' check (octet_length(driver_code) <= 32768),
  add column comparison text not null default 'text' check (comparison in ('text','json','unordered','nested_unordered'));
alter table public.interview_coding_questions
  add column starter_code text not null default '',
  add column driver_code text not null default '',
  add column comparison text not null default 'text',
  add column added_at timestamptz not null default now(),
  add column released_at timestamptz default now();
alter table public.interview_coding_questions alter column released_at drop default;

alter table private.coding_runs add column question_id uuid;
update private.coding_runs r set question_id = q.question_id
  from public.interview_coding_questions q where q.assignment_id = r.assignment_id;
alter table private.coding_runs alter column question_id set not null;
alter table private.coding_runs drop constraint coding_runs_assignment_id_fkey;
alter table public.interview_coding_questions drop constraint interview_coding_questions_pkey;
alter table public.interview_coding_questions add primary key (assignment_id, question_id);
alter table private.coding_runs add foreign key (assignment_id, question_id)
  references public.interview_coding_questions on delete cascade;
create index coding_run_question_history on private.coding_runs(assignment_id, question_id, created_at desc);

create or replace function private.freeze_coding_question() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.released_at is null and new.released_at is not null and
     (to_jsonb(old) - 'released_at') = (to_jsonb(new) - 'released_at') then return new; end if;
  raise exception 'Assigned coding questions are immutable';
end $$;

create or replace function public.save_coding_question(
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
     (p_definition->'private_cases' is distinct from '[]'::jsonb and not private.valid_coding_cases(p_definition->'private_cases')) then
    raise exception 'Invalid coding question examples or private grading cases';
  end if;
  if p_question_id is null and p_revision is null then
    insert into public.coding_questions(organization_id,title,prompt,input_format,output_format,examples,private_cases,starter_code,driver_code,comparison)
      values(p_org_id,btrim(p_definition->>'title'),btrim(p_definition->>'prompt'),btrim(p_definition->>'input_format'),
        btrim(p_definition->>'output_format'),p_definition->'examples',p_definition->'private_cases',
        coalesce(p_definition->>'starter_code',''),coalesce(p_definition->>'driver_code',''),coalesce(p_definition->>'comparison','text'))
      returning id into question_id;
  else
    update public.coding_questions set revision = revision + 1, title = btrim(p_definition->>'title'),
      prompt = btrim(p_definition->>'prompt'), input_format = btrim(p_definition->>'input_format'),
      output_format = btrim(p_definition->>'output_format'), examples = p_definition->'examples',
      private_cases = p_definition->'private_cases', starter_code = coalesce(p_definition->>'starter_code',''),
      driver_code = coalesce(p_definition->>'driver_code',''), comparison = coalesce(p_definition->>'comparison','text')
      where organization_id = p_org_id and id = p_question_id and revision = p_revision
      returning id into question_id;
    if not found then raise exception 'Revision conflict: reload the question bank and try again.'; end if;
  end if;
  return question_id;
end $$;


create function private.lock_coding_room(p_assignment_id uuid) returns public.applications
language plpgsql set search_path = '' as $$
declare app public.applications;
begin
  app := private.lock_interview_application((select application_id from public.interview_assignments
    where id = p_assignment_id), false);
  if not exists (select 1 from public.interview_assignments i
    join public.application_workflow w on w.application_id = i.application_id
    where i.id = p_assignment_id and i.state = 'active' and i.submitted_at is null and w.stage = 'interview'
      and (i.interviewer_id = auth.uid() or private.is_staff(i.organization_id,true))) then
    raise exception 'Interview unavailable';
  end if;
  return app;
end $$;

create or replace function public.assign_coding_question(
  p_assignment_id uuid, p_question_id uuid default null, p_revision integer default null,
  p_new_question jsonb default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare app public.applications;
begin
  app := private.lock_coding_room(p_assignment_id);
  if p_new_question is not null then
    if p_question_id is not null or p_revision is not null then raise exception 'Choose one question'; end if;
    p_question_id := public.save_coding_question(app.organization_id, p_new_question);
    p_revision := 1;
  end if;
  if exists (select 1 from public.interview_coding_questions
    where assignment_id = p_assignment_id and question_id = p_question_id) then
    raise exception 'Revision conflict: this question is already assigned.';
  end if;
  insert into public.interview_coding_questions(assignment_id,question_id,question_revision,title,prompt,
    input_format,output_format,examples,private_cases,starter_code,driver_code,comparison)
    select p_assignment_id,q.id,q.revision,q.title,q.prompt,q.input_format,q.output_format,
      q.examples,q.private_cases,q.starter_code,q.driver_code,q.comparison
    from public.coding_questions q where q.id = p_question_id and q.organization_id = app.organization_id
      and q.revision = p_revision;
  if not found then raise exception 'Question unavailable at this revision. Reload the interview.'; end if;
  return app.id;
end $$;

create function public.release_coding_question(p_assignment_id uuid, p_question_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare app public.applications;
begin
  app := private.lock_coding_room(p_assignment_id);
  if not exists (select 1 from public.interview_coding_questions
    where assignment_id = p_assignment_id and question_id = p_question_id) then
    raise exception 'Question unavailable';
  end if;
  update public.interview_coding_questions set released_at = clock_timestamp()
    where assignment_id = p_assignment_id and question_id = p_question_id and released_at is null;
  return app.id;
end $$;

-- A worker built for the old one-question schema must stop before claiming new runs.
alter view private.live_coding_assignments rename to active_interview_rooms;
create or replace view private.active_interview_rooms as
  select i.id as assignment_id, a.applicant_id, a.id as application_id
  from public.interview_assignments i join public.applications a on a.id = i.application_id
  join public.application_workflow w on w.application_id = a.id
  where a.lifecycle = 'submitted' and w.stage = 'interview' and i.state = 'active' and i.submitted_at is null;

create function public.own_interview_room(p_application_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select assignment_id from private.active_interview_rooms
  where application_id = p_application_id and applicant_id = auth.uid();
$$;

create function public.join_interview_room(p_application_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare room uuid;
begin
  perform 1 from public.applications where id = p_application_id and applicant_id = auth.uid() for update;
  room := public.own_interview_room(p_application_id);
  if room is null then raise exception 'Interview unavailable'; end if;
  update public.interview_assignments set joined_at = now() where id = room and joined_at is null;
  return room;
end $$;

drop function public.own_coding_question(uuid);
create function public.own_coding_question(p_application_id uuid)
returns table(assignment_id uuid, question_id uuid, question_revision integer, title text, prompt text,
  input_format text, output_format text, examples jsonb, starter_code text, driver_code text, comparison text)
language sql stable security definer set search_path = '' as $$
  select q.assignment_id,q.question_id,q.question_revision,q.title,q.prompt,q.input_format,q.output_format,
    q.examples,q.starter_code,q.driver_code,q.comparison
    from public.interview_coding_questions q where q.assignment_id = public.own_interview_room(p_application_id)
    and q.released_at is not null order by q.released_at,q.question_id;
$$;

drop function public.coding_submission_neighbors(uuid);
drop function public.read_coding_run(uuid,uuid,text);
drop function public.start_coding_run(uuid,text,text);
create function public.start_coding_run(p_assignment_id uuid, p_mode text, p_source text, p_question_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare worker uuid; previous private.coding_runs; run_id uuid;
begin
  -- The application lock follows the same order as assignment closure and evaluation.
  perform 1 from public.applications a join public.interview_assignments i on i.application_id = a.id
    where i.id = p_assignment_id and a.applicant_id = auth.uid() for update of a;
  if p_question_id is null then
    select q.question_id into p_question_id from public.interview_coding_questions q
      join private.active_interview_rooms l using (assignment_id)
      where q.assignment_id = p_assignment_id and l.applicant_id = auth.uid() and q.released_at is not null
      order by q.released_at,q.question_id limit 1;
  end if;
  if not exists (select 1 from private.active_interview_rooms l
    join public.interview_coding_questions q using (assignment_id)
    where q.question_id = p_question_id and q.released_at is not null
      and l.assignment_id = p_assignment_id and l.applicant_id = auth.uid()) then
    raise exception 'Interview unavailable';
  end if;
  if p_mode is null or p_mode not in ('examples','submit') or p_source is null
     or octet_length(p_source) not between 1 and 65536 or btrim(p_source) = '' then
    raise exception 'Invalid coding run. Enter up to 64 KiB of C++ source.';
  end if;
  select instance_id into worker from private.coding_worker where online_until > clock_timestamp();
  if worker is null then raise exception 'Coding runner unavailable. Try again when it is online.'; end if;
  select * into previous from private.coding_runs where assignment_id = p_assignment_id
    and worker_id = worker and status in ('queued','running') and expires_at > clock_timestamp()
    order by created_at desc limit 1;
  if found then
    if previous.question_id = p_question_id and previous.mode = p_mode and previous.source = p_source then return previous.id; end if;
    raise exception 'Revision conflict: wait for the current coding run to finish.';
  end if;
  insert into private.coding_runs(assignment_id,question_id,worker_id,mode,source,expires_at)
    values(p_assignment_id,p_question_id,worker,p_mode,p_source,clock_timestamp() + interval '90 seconds')
    returning id into run_id;
  return run_id;
end $$;

create function public.read_coding_run(p_id uuid default null, p_assignment_id uuid default null, p_mode text default null, p_question_id uuid default null)
returns table (id uuid, assignment_id uuid, question_id uuid, question_revision integer, source text,
  mode text, created_at timestamptz, status text, result jsonb)
language sql stable security definer set search_path = '' as $$
  select r.id,r.assignment_id,q.question_id,q.question_revision,r.source,r.mode,r.created_at,
    case when r.status in ('queued','running') and
      (r.expires_at <= now() or not exists(select 1 from private.active_interview_rooms l
         where l.assignment_id = r.assignment_id) or not exists(select 1 from private.coding_worker cw
         where cw.instance_id = r.worker_id and cw.online_until > now())) then 'unavailable' else r.status end,
    r.result
  from private.coding_runs r join public.interview_coding_questions q using (assignment_id,question_id)
    join public.interview_assignments i on i.id = r.assignment_id
    join public.applications a on a.id = i.application_id
  where (p_id is not null or p_assignment_id is not null) and (p_id is null or r.id = p_id)
    and (p_assignment_id is null or r.assignment_id = p_assignment_id)
    and (p_question_id is null or r.question_id = p_question_id)
    and (p_mode is null or r.mode = p_mode)
    and (
      (q.released_at is not null and exists(select 1 from private.active_interview_rooms l
        where l.assignment_id = i.id and l.applicant_id = auth.uid())) or
      (r.mode = 'submit' and a.lifecycle = 'submitted' and a.applicant_id <> auth.uid() and i.state = 'active'
        and (private.is_staff(i.organization_id,true) or
          (i.interviewer_id = auth.uid() and private.is_staff(i.organization_id))))
    )
  order by r.created_at desc, r.id desc limit 1;
$$;
-- Page through one assignment's submissions using the same access check as the source and result.
create function public.coding_submission_neighbors(p_id uuid)
returns table (older uuid, newer uuid)
language sql stable security definer set search_path = '' as $$
  select (
    select r.id from private.coding_runs r
    where r.assignment_id = current_run.assignment_id and r.question_id = current_run.question_id and r.mode = 'submit'
      and (r.created_at, r.id) < (current_run.created_at, current_run.id)
    order by r.created_at desc, r.id desc limit 1
  ), (
    select r.id from private.coding_runs r
    where r.assignment_id = current_run.assignment_id and r.question_id = current_run.question_id and r.mode = 'submit'
      and (r.created_at, r.id) > (current_run.created_at, current_run.id)
    order by r.created_at, r.id limit 1
  )
  from public.read_coding_run(p_id => p_id, p_mode => 'submit') current_run;
$$;

revoke all on function private.lock_coding_room(uuid), public.release_coding_question(uuid,uuid),
  public.join_interview_room(uuid), public.own_interview_room(uuid), public.own_coding_question(uuid),
  public.start_coding_run(uuid,text,text,uuid), public.read_coding_run(uuid,uuid,text,uuid),
  public.coding_submission_neighbors(uuid) from public, anon, authenticated;
grant execute on function public.release_coding_question(uuid,uuid), public.join_interview_room(uuid),
  public.own_interview_room(uuid), public.own_coding_question(uuid), public.start_coding_run(uuid,text,text,uuid),
  public.read_coding_run(uuid,uuid,text,uuid), public.coding_submission_neighbors(uuid) to authenticated;
