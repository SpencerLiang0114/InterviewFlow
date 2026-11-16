create extension if not exists pgcrypto with schema extensions;

create table public.staff_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  email text not null,
  role text not null check (role in ('owner','lead','reviewer')),
  token_hash bytea not null check (octet_length(token_hash)=32),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default (clock_timestamp()+interval '7 days'),
  accepted_at timestamptz,
  revoked_at timestamptz,
  check (accepted_at is null or revoked_at is null)
);
create index staff_invitations_organization_email on public.staff_invitations(organization_id,email);

alter table public.staff_invitations enable row level security;
create policy invitation_managers on public.staff_invitations for select to authenticated
  using (private.is_staff(organization_id,true));
revoke all on public.staff_invitations from public,anon,authenticated;
grant select (id,organization_id,email,role,created_at,expires_at,accepted_at,revoked_at)
  on public.staff_invitations to authenticated;

alter table public.outbox_events
  alter column application_id drop not null,
  add column invitation_id uuid references public.staff_invitations(id),
  add constraint outbox_event_target check (
    (kind='staff_invitation' and invitation_id is not null and application_id is null)
    or (kind<>'staff_invitation' and invitation_id is null and application_id is not null)
  );

create function private.lock_invitation_manager(p_organization_id uuid) returns text
language plpgsql security definer set search_path='' as $$
declare actor_role text;
begin
  perform 1 from public.organizations where id=p_organization_id and private.is_staff(id,true) for update;
  if found then
    select role into actor_role from public.memberships
      where organization_id=p_organization_id and user_id=auth.uid() and active;
  end if;
  if actor_role is null or actor_role='reviewer' then
    raise exception 'Invitation management is unavailable for this account.';
  end if;
  return actor_role;
end $$;
revoke all on function private.lock_invitation_manager(uuid) from public,anon,authenticated;

create function public.create_staff_invitation(p_organization_id uuid,p_email text,p_role text)
returns table (invitation_id uuid, token text)
language plpgsql security definer set search_path='' as $$
declare
  actor_role text;
  intended_email text := lower(btrim(p_email));
  secret text;
begin
  actor_role := private.lock_invitation_manager(p_organization_id);
  if p_role is null or p_role not in ('owner','lead','reviewer') then
    raise exception 'Choose a valid staff role.';
  end if;
  if actor_role='lead' and p_role<>'reviewer' then
    raise exception 'Leads can only invite reviewers.';
  end if;
  if intended_email is null or length(intended_email)>254
    or intended_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Enter a valid email address.';
  end if;
  if exists(select 1 from public.memberships m join auth.users u on u.id=m.user_id
    where m.organization_id=p_organization_id and lower(u.email)=intended_email) then
    raise exception 'This email already has a membership. Manage it in the staff directory.';
  end if;
  if exists(select 1 from public.staff_invitations where organization_id=p_organization_id
    and email=intended_email and accepted_at is null and revoked_at is null and expires_at>clock_timestamp()) then
    raise exception 'A pending invitation already exists for this email.';
  end if;

  secret := encode(extensions.gen_random_bytes(32),'hex');
  insert into public.staff_invitations(organization_id,email,role,token_hash)
    values(p_organization_id,intended_email,p_role,sha256(convert_to(secret,'UTF8')))
    returning id into invitation_id;
  insert into public.outbox_events(deduplication_key,invitation_id,kind)
    values('staff_invitation:'||invitation_id,invitation_id,'staff_invitation');
  insert into public.audit_events(organization_id,actor_id,event,details)
    values(p_organization_id,auth.uid(),'Staff invitation created',
      jsonb_build_object('invitation_id',invitation_id,'role',p_role));
  token := secret;
  return next;
end $$;

create function public.revoke_staff_invitation(p_organization_id uuid,p_invitation_id uuid)
returns void
language plpgsql security definer set search_path='' as $$
declare actor_role text; invitation public.staff_invitations;
begin
  actor_role := private.lock_invitation_manager(p_organization_id);
  select * into invitation from public.staff_invitations where id=p_invitation_id
    and organization_id=p_organization_id;
  if not found or (actor_role='lead' and invitation.role<>'reviewer') then
    raise exception 'This invitation is unavailable for revocation.';
  end if;
  if invitation.revoked_at is not null then return; end if;
  if invitation.accepted_at is not null or invitation.expires_at<=clock_timestamp() then
    raise exception 'Only pending invitations can be revoked.';
  end if;
  update public.staff_invitations set revoked_at=clock_timestamp() where id=invitation.id;
  insert into public.audit_events(organization_id,actor_id,event,details)
    values(p_organization_id,auth.uid(),'Staff invitation revoked',
      jsonb_build_object('invitation_id',invitation.id,'role',invitation.role));
end $$;

create function public.accept_staff_invitation(p_invitation_id uuid,p_token text)
returns uuid
language plpgsql security definer set search_path='' as $$
declare
  intended_user uuid := auth.uid();
  verified_email text;
  invitation public.staff_invitations;
  org uuid;
  accepted_time timestamptz;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'This invitation link is invalid.';
  end if;
  select organization_id into org from public.staff_invitations
    where id=p_invitation_id and token_hash=sha256(convert_to(p_token,'UTF8'));
  if not found then raise exception 'This invitation link is invalid.'; end if;

  -- Application entry, membership changes, and invitation writes share this lock.
  perform 1 from public.organizations where id=org for update;
  select lower(email) into verified_email from auth.users
    where id=intended_user and email_confirmed_at is not null for share;
  if verified_email is null then raise exception 'Sign in with a verified email to accept this invitation.'; end if;

  select * into invitation from public.staff_invitations
    where id=p_invitation_id and token_hash=sha256(convert_to(p_token,'UTF8'));
  if not found then raise exception 'This invitation link is invalid.'; end if;
  if invitation.email<>verified_email then
    raise exception 'This invitation was sent to a different email address.';
  end if;
  if invitation.accepted_at is not null then raise exception 'This invitation has already been accepted.'; end if;
  if invitation.revoked_at is not null then raise exception 'This invitation was revoked. Ask your team for a new link.'; end if;
  accepted_time := clock_timestamp();
  if invitation.expires_at<=accepted_time then raise exception 'This invitation has expired. Ask your team for a new link.'; end if;
  if exists(select 1 from public.memberships where organization_id=org and user_id=intended_user) then
    raise exception 'You already have a membership in this team. Ask an owner or lead if your access needs to change.';
  end if;

  -- The membership trigger checks for a current application under the same lock.
  insert into public.memberships(organization_id,user_id,role,display_name)
    values(org,intended_user,invitation.role,
      coalesce((select nullif(btrim(preferred_name),'') from public.profiles where id=intended_user),
        split_part(verified_email,'@',1)));
  update public.staff_invitations set accepted_at=accepted_time where id=invitation.id;
  insert into public.audit_events(organization_id,actor_id,event,details)
    values(org,intended_user,'Staff invitation accepted',
      jsonb_build_object('invitation_id',invitation.id,'role',invitation.role));
  return org;
end $$;

revoke all on function public.create_staff_invitation(uuid,text,text),
  public.revoke_staff_invitation(uuid,uuid),public.accept_staff_invitation(uuid,text)
  from public,anon,authenticated;
grant execute on function public.create_staff_invitation(uuid,text,text),
  public.revoke_staff_invitation(uuid,uuid),public.accept_staff_invitation(uuid,text)
  to authenticated;
