-- Freeze each offered toolchain with the question version; historical rows are C++20.
alter table public.coding_questions add column languages jsonb;
alter table public.interview_coding_questions add column languages jsonb;
-- Backfill before restoring the immutable-snapshot trigger.
alter table public.interview_coding_questions disable trigger freeze_coding_question;
update public.coding_questions set languages = jsonb_build_object('cpp',jsonb_build_object('starter_code',starter_code,'driver_code',driver_code));
update public.interview_coding_questions set languages = jsonb_build_object('cpp',jsonb_build_object('starter_code',starter_code,'driver_code',driver_code));
alter table public.interview_coding_questions enable trigger freeze_coding_question;
alter table public.coding_questions alter column languages set not null;
alter table public.interview_coding_questions alter column languages set not null;
alter table private.coding_runs add column language text not null default 'cpp' check (language in ('cpp','python3','java'));

create function private.valid_coding_languages(options jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare item record;
begin
  if jsonb_typeof(options) is distinct from 'object' or options = '{}'::jsonb then return false; end if;
  for item in select * from jsonb_each(options) loop
    if item.key not in ('cpp','python3','java') or jsonb_typeof(item.value) is distinct from 'object'
      or item.value - array['starter_code','driver_code'] <> '{}'::jsonb
      or jsonb_typeof(item.value->'starter_code') is distinct from 'string'
      or jsonb_typeof(item.value->'driver_code') is distinct from 'string'
      or octet_length(item.value->>'starter_code') > 65536
      or octet_length(item.value->>'driver_code') > 32768 then return false; end if;
  end loop;
  return true;
end $$;
-- Legacy inserts supply the C++ fields; explicit language configs are canonical.
create function private.normalize_coding_languages() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.languages is null then
    new.languages := jsonb_build_object('cpp',jsonb_build_object('starter_code',new.starter_code,'driver_code',new.driver_code));
  end if;
  new.starter_code := coalesce(new.languages->'cpp'->>'starter_code','');
  new.driver_code := coalesce(new.languages->'cpp'->>'driver_code','');
  return new;
end $$;
create trigger normalize_coding_languages before insert or update on public.coding_questions
  for each row execute function private.normalize_coding_languages();
create trigger normalize_coding_languages before insert on public.interview_coding_questions
  for each row execute function private.normalize_coding_languages();
revoke all on function private.normalize_coding_languages() from public,anon,authenticated;

alter table public.coding_questions add check (private.valid_coding_languages(languages));
alter table public.interview_coding_questions add check (private.valid_coding_languages(languages));

create or replace function public.save_coding_question(
  p_org_id uuid, p_definition jsonb, p_question_id uuid default null, p_revision integer default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare question_id uuid; field text; options jsonb;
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
  options := p_definition->'languages';
  if options is null then
    if p_question_id is not null then
      select q.languages into options from public.coding_questions q
        where q.id = p_question_id and q.organization_id = p_org_id;
    end if;
    options := coalesce(options,'{}'::jsonb) || jsonb_build_object('cpp',jsonb_build_object(
      'starter_code',coalesce(p_definition->>'starter_code',''),'driver_code',coalesce(p_definition->>'driver_code','')));
  end if;
  if not private.valid_coding_languages(options) then raise exception 'Choose at least one valid coding language'; end if;
  if p_question_id is null and p_revision is null then
    insert into public.coding_questions(organization_id,title,prompt,input_format,output_format,examples,private_cases,starter_code,driver_code,comparison,languages)
      values(p_org_id,btrim(p_definition->>'title'),btrim(p_definition->>'prompt'),btrim(p_definition->>'input_format'),
        btrim(p_definition->>'output_format'),p_definition->'examples',p_definition->'private_cases',
        coalesce(p_definition->>'starter_code',''),coalesce(p_definition->>'driver_code',''),coalesce(p_definition->>'comparison','text'),options)
      returning id into question_id;
  else
    update public.coding_questions set revision = revision + 1, title = btrim(p_definition->>'title'),
      prompt = btrim(p_definition->>'prompt'), input_format = btrim(p_definition->>'input_format'),
      output_format = btrim(p_definition->>'output_format'), examples = p_definition->'examples',
      private_cases = p_definition->'private_cases', starter_code = coalesce(p_definition->>'starter_code',''),
      driver_code = coalesce(p_definition->>'driver_code',''), comparison = coalesce(p_definition->>'comparison','text'), languages = options
      where organization_id = p_org_id and id = p_question_id and revision = p_revision
      returning id into question_id;
    if not found then raise exception 'Revision conflict: reload the question bank and try again.'; end if;
  end if;
  return question_id;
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
    input_format,output_format,examples,private_cases,starter_code,driver_code,comparison,languages)
    select p_assignment_id,q.id,q.revision,q.title,q.prompt,q.input_format,q.output_format,
      q.examples,q.private_cases,q.starter_code,q.driver_code,q.comparison,q.languages
    from public.coding_questions q where q.id = p_question_id and q.organization_id = app.organization_id
      and q.revision = p_revision;
  if not found then raise exception 'Question unavailable at this revision. Reload the interview.'; end if;
  return app.id;
end $$;

drop function public.own_coding_question(uuid);
create function public.own_coding_question(p_application_id uuid)
returns table(assignment_id uuid, question_id uuid, question_revision integer, title text, prompt text,
  input_format text, output_format text, examples jsonb, starter_code text, driver_code text, comparison text, languages jsonb)
language sql stable security definer set search_path = '' as $$
  select q.assignment_id,q.question_id,q.question_revision,q.title,q.prompt,q.input_format,q.output_format,
    q.examples,q.starter_code,q.driver_code,q.comparison,q.languages
    from public.interview_coding_questions q where q.assignment_id = public.own_interview_room(p_application_id)
    and q.released_at is not null order by q.released_at,q.question_id;
$$;

drop function public.coding_submission_neighbors(uuid);
drop function public.read_coding_run(uuid,uuid,text,uuid);
drop function public.start_coding_run(uuid,text,text,uuid);
create function public.start_coding_run(p_assignment_id uuid, p_mode text, p_source text, p_question_id uuid default null, p_language text default 'cpp')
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
  if p_language is null or not exists (select 1 from public.interview_coding_questions q where q.assignment_id = p_assignment_id and q.question_id = p_question_id and q.languages ? p_language) then
    raise exception 'Language unavailable for this question';
  end if;
  if p_mode is null or p_mode not in ('examples','submit') or p_source is null
     or octet_length(p_source) not between 1 and 65536 or btrim(p_source) = '' then
    raise exception 'Invalid coding run. Enter up to 64 KiB of source code.';
  end if;
  select instance_id into worker from private.coding_worker where online_until > clock_timestamp();
  if worker is null then raise exception 'Coding runner unavailable. Try again when it is online.'; end if;
  select * into previous from private.coding_runs where assignment_id = p_assignment_id
    and worker_id = worker and status in ('queued','running') and expires_at > clock_timestamp()
    order by created_at desc limit 1;
  if found then
    if previous.question_id = p_question_id and previous.language = p_language and previous.mode = p_mode and previous.source = p_source then return previous.id; end if;
    raise exception 'Revision conflict: wait for the current coding run to finish.';
  end if;
  insert into private.coding_runs(assignment_id,question_id,worker_id,mode,source,language,expires_at)
    values(p_assignment_id,p_question_id,worker,p_mode,p_source,p_language,clock_timestamp() + interval '90 seconds')
    returning id into run_id;
  return run_id;
end $$;

create function public.read_coding_run(p_id uuid default null, p_assignment_id uuid default null, p_mode text default null, p_question_id uuid default null, p_language text default null)
returns table (id uuid, assignment_id uuid, question_id uuid, question_revision integer, source text,
  mode text, created_at timestamptz, status text, result jsonb, language text)
language sql stable security definer set search_path = '' as $$
  select r.id,r.assignment_id,q.question_id,q.question_revision,r.source,r.mode,r.created_at,
    case when r.status in ('queued','running') and
      (r.expires_at <= now() or not exists(select 1 from private.active_interview_rooms l
         where l.assignment_id = r.assignment_id) or not exists(select 1 from private.coding_worker cw
         where cw.instance_id = r.worker_id and cw.online_until > now())) then 'unavailable' else r.status end,
    r.result,r.language
  from private.coding_runs r join public.interview_coding_questions q using (assignment_id,question_id)
    join public.interview_assignments i on i.id = r.assignment_id
    join public.applications a on a.id = i.application_id
  where (p_id is not null or p_assignment_id is not null) and (p_id is null or r.id = p_id)
    and (p_assignment_id is null or r.assignment_id = p_assignment_id)
    and (p_question_id is null or r.question_id = p_question_id)
    and (p_mode is null or r.mode = p_mode)
    and (p_language is null or r.language = p_language)
    and (
      (q.released_at is not null and exists(select 1 from private.active_interview_rooms l
        where l.assignment_id = i.id and l.applicant_id = auth.uid())) or
      (r.mode = 'submit' and a.lifecycle = 'submitted' and a.applicant_id <> auth.uid() and i.state = 'active'
        and (private.is_staff(i.organization_id,true) or
          (i.interviewer_id = auth.uid() and private.is_staff(i.organization_id))))
    )
  order by r.created_at desc, r.id desc limit 1;
$$;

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

drop function private.judge_claim(uuid);
create function private.judge_claim(p_instance uuid)
returns table(id uuid, source text, mode text, examples jsonb, private_cases jsonb, driver_code text, comparison text, language text)
language sql security definer set search_path = '' as $$
  with next_job as (
    select r.id,q.examples,q.languages->r.language->>'driver_code' as driver_code,q.comparison,
      case when r.mode = 'submit' then q.private_cases else '[]'::jsonb end as private_cases
    from private.coding_runs r
    join private.active_interview_rooms l using(assignment_id)
    join public.interview_coding_questions q using(assignment_id,question_id)
    join private.coding_worker w on w.instance_id = r.worker_id
    where q.released_at is not null and r.worker_id = p_instance and r.status = 'queued'
      and r.expires_at > clock_timestamp() and w.online_until > clock_timestamp()
    order by r.created_at,r.id limit 1 for update of r skip locked
  )
  update private.coding_runs r set status = 'running', expires_at = clock_timestamp() + interval '4 minutes'
    from next_job j where r.id = j.id
    returning r.id,r.source,r.mode,j.examples,j.private_cases,j.driver_code,j.comparison,r.language;
$$;


revoke all on function private.valid_coding_languages(jsonb), public.own_coding_question(uuid),
  public.start_coding_run(uuid,text,text,uuid,text), public.read_coding_run(uuid,uuid,text,uuid,text),
  public.coding_submission_neighbors(uuid) from public,anon,authenticated;
grant execute on function public.own_coding_question(uuid), public.start_coding_run(uuid,text,text,uuid,text),
  public.read_coding_run(uuid,uuid,text,uuid,text), public.coding_submission_neighbors(uuid) to authenticated;
revoke all on function private.judge_claim(uuid) from public,anon,authenticated,service_role;
grant execute on function private.judge_claim(uuid) to interviewflow_judge;
