alter table public.organizations add column revision integer not null default 0;
alter table public.cycles add column revision integer not null default 0;
alter table public.cycles add constraint two_independent_reviews check (required_review_count=2);
alter table public.audit_events add column cycle_id uuid references public.cycles(id);
alter table public.audit_events add column details jsonb;
create policy configuration_audit_read on public.audit_events for select to authenticated
  using (application_id is null and private.is_staff(organization_id,true));

create function private.validate_cycle_metadata(d jsonb) returns void
language plpgsql set search_path='' as $$
declare s jsonb; deadline timestamptz;
begin
  if jsonb_typeof(d) is distinct from 'object' or pg_column_size(d)>40000
    or not d ?& array['slug','title','eligibility','deadline','timezone','subteams']
    or d-array['slug','title','eligibility','deadline','timezone','subteams']<>'{}'::jsonb then raise exception 'Invalid cycle fields'; end if;
  if jsonb_typeof(d->'slug') is distinct from 'string' or length(d->>'slug')>80 or (d->>'slug') !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or jsonb_typeof(d->'title') is distinct from 'string' or length(trim(d->>'title')) not between 1 and 160
    or jsonb_typeof(d->'eligibility') is distinct from 'string' or length(trim(d->>'eligibility')) not between 1 and 4000
    or jsonb_typeof(d->'timezone') is distinct from 'string'
    or not exists(select 1 from pg_catalog.pg_timezone_names where name=d->>'timezone') then raise exception 'Invalid cycle metadata or timezone'; end if;
  if jsonb_typeof(d->'deadline') is distinct from 'string' or (d->>'deadline') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$' then raise exception 'Invalid deadline: include an explicit UTC offset'; end if;
  deadline:=(d->>'deadline')::timestamptz;
  if not isfinite(deadline) or deadline<=clock_timestamp() then raise exception 'Invalid deadline: choose a future time'; end if;
  if jsonb_typeof(d->'subteams') is distinct from 'array' then raise exception 'Invalid subteams'; end if;
  if jsonb_array_length(d->'subteams') not between 1 and 30 then raise exception 'Invalid subteams: choose 1 to 30'; end if;
  for s in select * from jsonb_array_elements(d->'subteams') loop
    if jsonb_typeof(s) is distinct from 'object' or not s ?& array['id','name','description'] or s-array['id','name','description']<>'{}'::jsonb
      or jsonb_typeof(s->'id') is distinct from 'string' or length(s->>'id')>80 or (s->>'id') !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
      or jsonb_typeof(s->'name') is distinct from 'string' or length(trim(s->>'name')) not between 1 and 120
      or jsonb_typeof(s->'description') is distinct from 'string' or length(s->>'description')>2000 then raise exception 'Invalid subteam metadata'; end if;
  end loop;
  if (select count(distinct team.value->>'id') from jsonb_array_elements(d->'subteams') team(value))<>jsonb_array_length(d->'subteams') then raise exception 'Choose different subteam identifiers'; end if;
end $$;

create function public.save_cycle(p_organization_id uuid, p_id uuid, p_revision integer, p_data jsonb) returns public.cycles
language plpgsql security definer set search_path='' as $$
declare c public.cycles;
begin
  perform 1 from public.organizations where id=p_organization_id for share;
  if not private.is_staff(p_organization_id,true) then raise exception 'Cycle unavailable'; end if;
  if p_revision is null or p_revision<0 then raise exception 'Invalid revision'; end if;
  perform private.validate_cycle_metadata(p_data);
  if p_id is null then
    if p_revision<>0 then raise exception 'Invalid revision'; end if;
    insert into public.cycles(organization_id,slug,title,state,deadline,timezone,eligibility,subteams,form_definition)
      values(p_organization_id,p_data->>'slug',p_data->>'title','draft',(p_data->>'deadline')::timestamptz,p_data->>'timezone',p_data->>'eligibility',p_data->'subteams','[]') returning * into c;
    insert into public.cycle_rubrics(cycle_id,definition) values(c.id,'[]');
  else
    select * into c from public.cycles where id=p_id and organization_id=p_organization_id for update;
    if not found then raise exception 'Cycle unavailable'; end if;
    if c.revision<>p_revision then raise exception 'Revision conflict: reload the saved version'; end if;
    if c.state<>'draft' then raise exception 'Published cycle configuration is frozen'; end if;
    update public.cycles set slug=p_data->>'slug',title=p_data->>'title',deadline=(p_data->>'deadline')::timestamptz,
      timezone=p_data->>'timezone',eligibility=p_data->>'eligibility',subteams=p_data->'subteams',revision=revision+1 where id=c.id returning * into c;
  end if;
  return c;
exception when unique_violation then raise exception 'Choose a unique cycle slug within this organization';
end $$;

create function public.manage_cycle(p_id uuid, p_revision integer, p_state text, p_deadline timestamptz) returns public.cycles
language plpgsql security definer set search_path='' as $$
declare c public.cycles; org uuid;
begin
  select organization_id into org from public.cycles where id=p_id;
  perform 1 from public.organizations where id=org for share;
  if not private.is_staff(org,true) then raise exception 'Cycle unavailable'; end if;
  select * into c from public.cycles where id=p_id for update;
  if p_revision is null or p_revision<0 then raise exception 'Invalid revision'; end if;
  if c.revision<>p_revision then raise exception 'Revision conflict: reload the saved version'; end if;
  if p_state is null or p_deadline is null or not isfinite(p_deadline) then raise exception 'Invalid cycle transition'; end if;
  if c.state='archived' or c.state='draft' or not (p_state=c.state or (c.state='open' and p_state='closed') or (c.state='closed' and p_state='archived')) then raise exception 'Invalid cycle transition'; end if;
  if p_deadline<c.deadline then raise exception 'Published deadline cannot be shortened'; end if;
  update public.cycles set state=p_state,deadline=p_deadline,revision=revision+1 where id=c.id returning * into c;
  return c;
end $$;

create function public.save_organization_profile(p_id uuid, p_revision integer, p_description text, p_contact_email text) returns public.organizations
language plpgsql security definer set search_path='' as $$
declare o public.organizations;
begin
  select * into o from public.organizations where id=p_id for update;
  if not found or not private.is_staff(p_id,true) then raise exception 'Organization unavailable'; end if;
  if p_revision is null or p_revision<0 then raise exception 'Invalid revision'; end if;
  if o.revision<>p_revision then raise exception 'Revision conflict: reload the saved version'; end if;
  if p_description is null or length(p_description)>4000 or p_contact_email is null or length(p_contact_email)>254 or p_contact_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Invalid organization profile'; end if;
  update public.organizations set description=p_description,contact_email=p_contact_email,revision=revision+1 where id=p_id returning * into o;
  return o;
end $$;

-- Enforce terminal archive and freeze identifiers/metadata as well as the M1 evidence configuration.
create or replace function private.freeze_cycle() returns trigger language plpgsql set search_path='' as $$
begin
  if old.state='archived' and new is distinct from old then raise exception 'Archived cycle is immutable'; end if;
  if old.state<>'draft' and (new.form_definition<>old.form_definition or new.subteams<>old.subteams or new.required_review_count<>old.required_review_count or new.organization_id<>old.organization_id or new.slug<>old.slug or new.title<>old.title or new.eligibility<>old.eligibility or new.timezone<>old.timezone or new.deadline<old.deadline or new.state='draft') then
    raise exception 'Published cycle configuration is frozen';
  end if;
  if old.state='closed' and new.state not in ('closed','archived') then raise exception 'Invalid cycle transition'; end if;
  if old.state='draft' and new.state='open' and new.required_review_count<>2 then raise exception 'Two independent reviews required'; end if;
  return new;
end $$;

create function private.audit_configuration() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='cycles' then
    insert into public.audit_events(organization_id,cycle_id,actor_id,event,details)
      values(new.organization_id,new.id,auth.uid(),case when tg_op='INSERT' then 'Cycle draft created' else 'Cycle configuration changed' end,
        jsonb_build_object('before',case when tg_op='UPDATE' then to_jsonb(old) else null end,'after',to_jsonb(new)));
  else
    insert into public.audit_events(organization_id,actor_id,event,details)
      values(new.id,auth.uid(),'Organization profile changed',jsonb_build_object('before',to_jsonb(old),'after',to_jsonb(new)));
  end if;
  return new;
end $$;
create trigger audit_cycle after insert or update on public.cycles for each row execute function private.audit_configuration();
create trigger audit_organization_profile after update on public.organizations for each row execute function private.audit_configuration();
revoke all on function private.validate_cycle_metadata(jsonb),private.audit_configuration() from public,anon,authenticated;
revoke all on function public.save_cycle(uuid,uuid,integer,jsonb),public.manage_cycle(uuid,integer,text,timestamptz),public.save_organization_profile(uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.save_cycle(uuid,uuid,integer,jsonb),public.manage_cycle(uuid,integer,text,timestamptz),public.save_organization_profile(uuid,integer,text,text) to authenticated;

-- Serialize application entry/submission with cycle closure.
create or replace function public.start_application(p_cycle_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare c public.cycles; result uuid;
begin
  if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null) then raise exception 'Verified email required'; end if;
  select * into c from public.cycles where id=p_cycle_id;
  if not found then raise exception 'Cycle unavailable'; end if;
  perform 1 from public.organizations where id=c.organization_id for update;
  select * into c from public.cycles where id=p_cycle_id for share;
  select id into result from public.applications where cycle_id=c.id and applicant_id=auth.uid();
  if result is not null then return result; end if;
  if c.state<>'open' or clock_timestamp()>=c.deadline then raise exception 'Applications are closed'; end if;
  if private.is_staff(c.organization_id) then raise exception 'Staff cannot apply within their organization'; end if;
  insert into public.applications(organization_id,cycle_id,applicant_id) values(c.organization_id,c.id,auth.uid()) returning id into result;
  return result;
end $$;

-- Serialize application entry/submission with cycle closure.
create or replace function public.submit_application(p_id uuid, p_revision integer) returns public.applications
language plpgsql security definer set search_path='' as $$
declare a public.applications; c public.cycles; email text; submitted_time timestamptz;
begin
  if p_revision is null or p_revision<0 then raise exception 'Invalid revision'; end if;
  select * into a from public.applications where id=p_id and applicant_id=auth.uid() for update;
  if not found then raise exception 'Application unavailable'; end if;
  if a.lifecycle='submitted' then return a; end if;
  if a.lifecycle<>'draft' then raise exception 'Application is locked'; end if;
  if a.revision<>p_revision then raise exception 'Revision conflict: reload the saved version'; end if;
  select * into c from public.cycles where id=a.cycle_id for share;
  if c.state<>'open' or clock_timestamp()>=c.deadline then raise exception 'The application deadline has passed'; end if;
  if private.is_staff(c.organization_id) then raise exception 'Staff cannot apply within their organization'; end if;
  select u.email into email from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null;
  if email is null then raise exception 'Verified email required'; end if;
  perform private.validate_application(c,a.draft,true);
  submitted_time:=clock_timestamp();
  if submitted_time>=c.deadline then raise exception 'The application deadline has passed'; end if;
  update public.applications set lifecycle='submitted',revision=revision+1,submitted_at=submitted_time,updated_at=submitted_time,
    snapshot=a.draft || jsonb_build_object('email',email,'form_definition',c.form_definition,'subteams',c.subteams,'attachments','[]'::jsonb)
    where id=a.id returning * into a;
  insert into public.application_workflow(application_id,organization_id) values(a.id,a.organization_id);
  insert into public.audit_events(organization_id,application_id,actor_id,event) values(a.organization_id,a.id,auth.uid(),'Application submitted');
  insert into public.outbox_events(deduplication_key,application_id,kind) values('receipt:'||a.id,a.id,'application_receipt');
  return a;
end $$;
