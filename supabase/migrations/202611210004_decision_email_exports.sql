create table public.decision_email_exporters (
  organization_id uuid not null,
  cycle_id uuid not null,
  user_id uuid not null,
  primary key (cycle_id, user_id),
  foreign key (cycle_id, organization_id) references public.cycles(id, organization_id) on delete cascade,
  foreign key (organization_id, user_id) references public.memberships(organization_id, user_id) on delete cascade
);
alter table public.decision_email_exporters enable row level security;
revoke all on public.decision_email_exporters from public, anon, authenticated;
grant select on public.decision_email_exporters to authenticated;
create policy decision_email_exporter_read on public.decision_email_exporters for select to authenticated using (
  private.is_staff(organization_id) and (user_id = auth.uid() or private.is_staff(organization_id, true))
);

create function public.set_decision_email_exporter(p_org_id uuid, p_cycle_id uuid, p_user_id uuid, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.organizations where id = p_org_id for update;
  if p_enabled is null or not private.is_staff(p_org_id, true) or not exists
    (select 1 from public.cycles where id = p_cycle_id and organization_id = p_org_id and state <> 'draft') then
    raise exception 'Email export access unavailable';
  end if;
  if p_enabled then
    if not exists (select 1 from public.memberships where organization_id = p_org_id and user_id = p_user_id and active and role = 'reviewer') then
      raise exception 'Choose an active reviewer';
    end if;
    insert into public.decision_email_exporters(organization_id, cycle_id, user_id)
      values(p_org_id, p_cycle_id, p_user_id) on conflict do nothing;
  else
    delete from public.decision_email_exporters where organization_id = p_org_id and cycle_id = p_cycle_id and user_id = p_user_id;
  end if;
end $$;
revoke all on function public.set_decision_email_exporter(uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.set_decision_email_exporter(uuid,uuid,uuid,boolean) to authenticated;

-- Changing membership requires a new reviewer designation when the member returns.
create function private.clear_decision_email_exporter() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.decision_email_exporters where organization_id = new.organization_id and user_id = new.user_id;
  return new;
end $$;
revoke all on function private.clear_decision_email_exporter() from public, anon, authenticated;
create trigger clear_decision_email_exporter after update on public.memberships
  for each row when (old.active is distinct from new.active or old.role is distinct from new.role)
  execute function private.clear_decision_email_exporter();

create function public.export_decision_emails(p_org_id uuid, p_cycle_id uuid, p_outcome text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  -- Serialize authorization with membership changes and designation revocation.
  perform 1 from public.organizations where id = p_org_id for share;
  if p_outcome is null or p_outcome not in ('accepted','waitlisted','rejected') or not exists
    (select 1 from public.cycles where id = p_cycle_id and organization_id = p_org_id and state <> 'draft')
    or not private.is_staff(p_org_id) or not (private.is_staff(p_org_id, true) or exists
      (select 1 from public.decision_email_exporters where organization_id = p_org_id and cycle_id = p_cycle_id and user_id = auth.uid())) then
    raise exception 'Decision email export unavailable';
  end if;
  return (
    with recipients as (
      select distinct lower(btrim(a.snapshot->>'email')) as email
      from public.applications a
      join lateral (select outcome from public.published_decisions where application_id = a.id order by version desc limit 1) p on true
      where a.organization_id = p_org_id and a.cycle_id = p_cycle_id and a.lifecycle = 'submitted'
        and p.outcome = p_outcome and btrim(coalesce(a.snapshot->>'email','')) <> ''
    )
    select jsonb_build_object('count', count(*), 'emails', coalesce(jsonb_agg(email order by email), '[]'::jsonb)) from recipients
  );
end $$;
revoke all on function public.export_decision_emails(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.export_decision_emails(uuid,uuid,text) to authenticated;
