create function public.close_screening_assignment(p_assignment_id uuid, p_state text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  assignment public.review_assignments;
  application public.applications;
  actor uuid := auth.uid();
begin
  if p_state is null or p_state not in ('recused', 'revoked') then
    raise exception 'Invalid screening assignment transition';
  end if;

  select * into assignment from public.review_assignments where id = p_assignment_id;
  if not found or not private.is_staff(assignment.organization_id, p_state = 'revoked')
    or (p_state = 'recused' and assignment.reviewer_id is distinct from actor) then
    raise exception 'Screening assignment unavailable';
  end if;

  -- Share the lock order with review submission and membership changes.
  perform 1 from public.organizations where id = assignment.organization_id for share;
  if not private.is_staff(assignment.organization_id, p_state = 'revoked') then
    raise exception 'Screening assignment unavailable. Reload the workspace.';
  end if;
  select * into application from public.applications where id = assignment.application_id for update;
  select * into assignment from public.review_assignments where id = p_assignment_id;
  if application.lifecycle <> 'submitted' then
    raise exception 'Revision conflict: this application was withdrawn.';
  end if;
  if assignment.completed_at is not null then
    raise exception 'Revision conflict: the review was already submitted.';
  end if;
  if assignment.state <> 'active' then
    raise exception 'Revision conflict: this assignment is no longer active.';
  end if;

  update public.review_assignments set state = p_state where id = assignment.id;
  insert into public.audit_events(organization_id, application_id, actor_id, event, details)
    values (assignment.organization_id, application.id, actor,
      case p_state when 'recused' then 'Screening reviewer recused' else 'Screening assignment revoked' end,
      jsonb_build_object('assignment_id', assignment.id, 'reviewer_id', assignment.reviewer_id,
        'cycle_id', application.cycle_id));
  return application.id;
end $$;

revoke all on function public.close_screening_assignment(uuid, text) from public, anon, authenticated;
grant execute on function public.close_screening_assignment(uuid, text) to authenticated;
