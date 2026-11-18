-- Only the local worker uses these tables. Session RPCs expose authorized projections.
create table private.coding_worker (
  singleton boolean primary key default true check (singleton),
  instance_id uuid not null,
  online_until timestamptz not null
);
create table private.coding_runs (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.interview_coding_questions on delete cascade,
  worker_id uuid not null,
  mode text not null check (mode in ('examples','submit')),
  source text not null check (octet_length(source) between 1 and 65536),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  status text not null default 'queued' check (status in ('queued','running','completed','unavailable')),
  result jsonb,
  check ((status = 'completed') = (result is not null))
);
create index coding_run_history on private.coding_runs(assignment_id,created_at desc);
create index coding_run_queue on private.coding_runs(worker_id,created_at) where status = 'queued';

create view private.live_coding_assignments as
  select i.id as assignment_id, a.applicant_id
  from public.interview_assignments i join public.applications a on a.id = i.application_id
  join public.application_workflow w on w.application_id = a.id
  where a.lifecycle = 'submitted' and w.stage = 'interview' and i.state = 'active' and i.submitted_at is null;

create function public.start_coding_run(p_assignment_id uuid, p_mode text, p_source text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare worker uuid; previous private.coding_runs; run_id uuid;
begin
  -- The application lock follows the same order as assignment closure and evaluation.
  perform 1 from public.applications a join public.interview_assignments i on i.application_id = a.id
    where i.id = p_assignment_id and a.applicant_id = auth.uid() for update of a;
  if not exists (select 1 from private.live_coding_assignments l
    join public.interview_coding_questions q using (assignment_id)
    where l.assignment_id = p_assignment_id and l.applicant_id = auth.uid()) then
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
    if previous.mode = p_mode and previous.source = p_source then return previous.id; end if;
    raise exception 'Revision conflict: wait for the current coding run to finish.';
  end if;
  insert into private.coding_runs(assignment_id,worker_id,mode,source,expires_at)
    values(p_assignment_id,worker,p_mode,p_source,clock_timestamp() + interval '90 seconds')
    returning id into run_id;
  return run_id;
end $$;

create function public.read_coding_run(p_id uuid default null, p_assignment_id uuid default null, p_mode text default null)
returns table (id uuid, assignment_id uuid, question_id uuid, question_revision integer, source text,
  mode text, created_at timestamptz, status text, result jsonb)
language sql stable security definer set search_path = '' as $$
  select r.id,r.assignment_id,q.question_id,q.question_revision,r.source,r.mode,r.created_at,
    case when r.status in ('queued','running') and
      (r.expires_at <= now() or not exists(select 1 from private.live_coding_assignments l
         where l.assignment_id = r.assignment_id) or not exists(select 1 from private.coding_worker cw
         where cw.instance_id = r.worker_id and cw.online_until > now())) then 'unavailable' else r.status end,
    r.result
  from private.coding_runs r join public.interview_coding_questions q using (assignment_id)
    join public.interview_assignments i on i.id = r.assignment_id
    join public.applications a on a.id = i.application_id
  where (p_id is not null or p_assignment_id is not null) and (p_id is null or r.id = p_id)
    and (p_assignment_id is null or r.assignment_id = p_assignment_id)
    and (p_mode is null or r.mode = p_mode)
    and (
      exists(select 1 from private.live_coding_assignments l
        where l.assignment_id = i.id and l.applicant_id = auth.uid()) or
      (r.mode = 'submit' and a.lifecycle = 'submitted' and a.applicant_id <> auth.uid() and i.state = 'active'
        and (private.is_staff(i.organization_id,true) or
          (i.interviewer_id = auth.uid() and private.is_staff(i.organization_id))))
    )
  order by r.created_at desc, r.id desc limit 1;
$$;
revoke all on private.coding_worker, private.coding_runs, private.live_coding_assignments from public,anon,authenticated;
revoke all on function public.start_coding_run(uuid,text,text), public.read_coding_run(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.start_coding_run(uuid,text,text), public.read_coding_run(uuid,uuid,text) to authenticated;
