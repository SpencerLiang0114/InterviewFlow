-- Page through one assignment's submissions using the same access check as the source and result.
create function public.coding_submission_neighbors(p_id uuid)
returns table (older uuid, newer uuid)
language sql stable security definer set search_path = '' as $$
  select (
    select r.id from private.coding_runs r
    where r.assignment_id = current_run.assignment_id and r.mode = 'submit'
      and (r.created_at, r.id) < (current_run.created_at, current_run.id)
    order by r.created_at desc, r.id desc limit 1
  ), (
    select r.id from private.coding_runs r
    where r.assignment_id = current_run.assignment_id and r.mode = 'submit'
      and (r.created_at, r.id) > (current_run.created_at, current_run.id)
    order by r.created_at, r.id limit 1
  )
  from public.read_coding_run(p_id => p_id, p_mode => 'submit') current_run;
$$;
revoke all on function public.coding_submission_neighbors(uuid) from public, anon, authenticated;
grant execute on function public.coding_submission_neighbors(uuid) to authenticated;
