-- The service login inherits this role. Only a live worker can claim or finish a run.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'interviewflow_judge') then
    create role interviewflow_judge nologin;
  end if;
end $$;
-- These existing SECURITY DEFINER triggers belong to their app tables. Granting
-- private schema usage to the worker must not let it attach them to other tables.
revoke execute on function private.revoke_member_interviews(), private.revoke_withdrawn_interviews() from public;
grant usage on schema private to interviewflow_judge;

create function private.judge_pulse(p_instance uuid) returns boolean
language sql security definer set search_path = '' as $$
  with renewed as (
    insert into private.coding_worker as w(singleton,instance_id,online_until)
      values(true,p_instance,clock_timestamp() + interval '12 seconds')
    on conflict(singleton) do update
      set instance_id = excluded.instance_id, online_until = excluded.online_until
      where (w.instance_id = p_instance and w.online_until > clock_timestamp())
         or (w.instance_id <> p_instance and w.online_until <= clock_timestamp())
    returning singleton
  ) select exists(select 1 from renewed);
$$;

create function private.judge_disconnect(p_instance uuid) returns void
language sql security definer set search_path = '' as $$
  delete from private.coding_worker where instance_id = p_instance;
$$;

create function private.judge_claim(p_instance uuid)
returns table(id uuid, source text, mode text, examples jsonb, private_cases jsonb, driver_code text, comparison text)
language sql security definer set search_path = '' as $$
  with next_job as (
    select r.id,q.examples,q.driver_code,q.comparison,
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
    returning r.id,r.source,r.mode,j.examples,j.private_cases,j.driver_code,j.comparison;
$$;

create function private.judge_finish(p_instance uuid, p_run uuid, p_result jsonb) returns void
language sql security definer set search_path = '' as $$
  update private.coding_runs r
    set status = case when p_result is null then 'unavailable' else 'completed' end, result = p_result
    where r.id = p_run and r.worker_id = p_instance and r.status = 'running'
      and r.expires_at > clock_timestamp()
      and exists (select 1 from private.active_interview_rooms l where l.assignment_id = r.assignment_id)
      and exists (select 1 from private.coding_worker w where w.instance_id = p_instance and w.online_until > clock_timestamp());
$$;

revoke all on function private.judge_pulse(uuid), private.judge_disconnect(uuid),
  private.judge_claim(uuid), private.judge_finish(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function private.judge_pulse(uuid), private.judge_disconnect(uuid),
  private.judge_claim(uuid), private.judge_finish(uuid,uuid,jsonb) to interviewflow_judge;
