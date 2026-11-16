alter table public.memberships add column revision integer not null default 0;

create or replace function private.membership_boundary() returns trigger
language plpgsql security definer set search_path='' as $$
declare org uuid := case when tg_op='DELETE' then old.organization_id else new.organization_id end;
begin
  perform 1 from public.organizations where id=org for update;
  if tg_op<>'INSERT' and old.active and old.role='owner'
    and (tg_op='DELETE' or not new.active or new.role<>'owner')
    and not exists(select 1 from public.memberships where organization_id=org
      and user_id<>old.user_id and active and role='owner') then
    raise exception 'At least one active owner is required';
  end if;
  if tg_op='DELETE' then return old; end if;

  if (new.active or (tg_op='UPDATE' and new.role<>old.role))
    and exists(select 1 from public.applications a where a.organization_id=org
    and a.applicant_id=new.user_id and a.lifecycle<>'withdrawn') then
    raise exception 'Applicant has an active application in this organization';
  end if;
  if tg_op='UPDATE' then
    if (new.role,new.active) is distinct from (old.role,old.active) then
      new.revision := old.revision+1;
    end if;
    if old.active and not new.active then
      -- Review completion also locks the organization before the application.
      perform 1 from public.applications where id in(select application_id from public.review_assignments
        where organization_id=org and reviewer_id=new.user_id) order by id for update;
      update public.review_assignments set state='revoked'
        where organization_id=org and reviewer_id=new.user_id and state='active';
    end if;
  end if;
  return new;
end $$;

create trigger membership_delete_boundary before delete on public.memberships
  for each row execute function private.membership_boundary();

create or replace function private.assignment_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare a public.applications; required integer; frozen timestamptz;
begin
  -- An assignment becoming active must either precede revocation or see the inactive member.
  if new.state='active' and (tg_op='INSERT' or old.state<>'active') then
    perform 1 from public.organizations where id=new.organization_id for share;
  end if;
  select * into a from public.applications where id=new.application_id for update;
  if tg_op='UPDATE' and (new.application_id<>old.application_id or new.reviewer_id<>old.reviewer_id or new.organization_id<>old.organization_id or new.completed_at is distinct from old.completed_at and old.completed_at is not null) then
    raise exception 'Assignment identity and completion are immutable';
  end if;
  if new.state='active' then
    if a.lifecycle<>'submitted' or a.applicant_id=new.reviewer_id or not exists(select 1 from public.memberships where organization_id=a.organization_id and user_id=new.reviewer_id and active) then raise exception 'Ineligible assignment'; end if;
    select discussion_unlocked_at into frozen from public.application_workflow where application_id=a.id;
    if frozen is not null and (tg_op='INSERT' or old.state<>'active') then raise exception 'Independent screening is frozen'; end if;
    select required_review_count into required from public.cycles where id=a.cycle_id;
    if (select count(*) from public.review_assignments where application_id=a.id and id<>new.id and (state='active' or completed_at is not null)) >= required then raise exception 'Required screening slots are already filled'; end if;
  end if;
  return new;
end $$;

create function public.manage_membership(
  p_organization_id uuid, p_user_id uuid, p_revision integer, p_role text, p_active boolean
) returns public.memberships
language plpgsql security definer set search_path='' as $$
declare actor_role text; target public.memberships; saved public.memberships;
begin
  if p_role is null or p_role not in ('owner','lead','reviewer') or p_active is null
    or p_revision is null or p_revision<0 then raise exception 'Invalid membership change'; end if;

  -- Lock before reading either membership so concurrent requests use the live role and owner count.
  perform 1 from public.organizations where id=p_organization_id and private.is_staff(id,true) for update;
  if not found then raise exception 'Membership management unavailable'; end if;
  select role into actor_role from public.memberships
    where organization_id=p_organization_id and user_id=auth.uid() and active;
  if actor_role is null or actor_role='reviewer' then raise exception 'Membership management unavailable'; end if;
  select * into target from public.memberships where organization_id=p_organization_id and user_id=p_user_id;
  if not found or (actor_role='lead' and (target.role<>'reviewer' or p_role<>'reviewer')) then
    raise exception 'Membership management unavailable';
  end if;
  if p_revision<>target.revision then raise exception 'Revision conflict: reload the staff directory'; end if;
  if p_role=target.role and p_active=target.active then return target; end if;
  update public.memberships set role=p_role, active=p_active
    where organization_id=p_organization_id and user_id=p_user_id returning * into saved;
  insert into public.audit_events(organization_id,actor_id,event,details) values (
    p_organization_id, auth.uid(),
    case when target.active and not p_active then 'Membership deactivated'
      when not target.active and p_active then 'Membership reactivated' else 'Membership role changed' end,
    jsonb_build_object('user_id',p_user_id,
      'before',jsonb_build_object('role',target.role,'active',target.active),
      'after',jsonb_build_object('role',saved.role,'active',saved.active)));
  return saved;
end $$;

revoke all on function public.manage_membership(uuid,uuid,integer,text,boolean) from public,anon,authenticated;
grant execute on function public.manage_membership(uuid,uuid,integer,text,boolean) to authenticated;
