-- Application credentials never bypass these policies. Mutation grants are RPC-only.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.organizations (
  id uuid primary key default gen_random_uuid(), slug text unique not null,
  name text not null, description text not null, contact_email text not null
);
create table public.profiles (
  id uuid primary key references auth.users(id), preferred_name text not null default ''
);
create table public.memberships (
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null references auth.users(id),
  role text not null check (role in ('owner','lead','reviewer')),
  display_name text not null, active boolean not null default true,
  primary key (organization_id,user_id)
);
create table public.cycles (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
  slug text not null, title text not null, state text not null check (state in ('draft','open','closed','archived')),
  deadline timestamptz not null, timezone text not null default 'America/New_York',
  eligibility text not null, subteams jsonb not null, form_definition jsonb not null,
  required_review_count integer not null default 2 check (required_review_count between 1 and 8),
  unique(organization_id,slug), unique(id,organization_id)
);
create table public.cycle_rubrics (
  cycle_id uuid primary key references public.cycles(id), definition jsonb not null
);
create table public.applications (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null,
  cycle_id uuid not null, applicant_id uuid not null references auth.users(id),
  lifecycle text not null default 'draft' check (lifecycle in ('draft','submitted','withdrawn')),
  draft jsonb not null default '{"preferred_name":"","graduation_year":"","major":"","preferences":[],"answers":{}}',
  revision integer not null default 0, snapshot jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), submitted_at timestamptz,
  foreign key(cycle_id,organization_id) references public.cycles(id,organization_id),
  unique(cycle_id,applicant_id), unique(id,organization_id),
  check ((lifecycle='draft' and snapshot is null and submitted_at is null) or (lifecycle<>'draft' and snapshot is not null and submitted_at is not null))
);
create table public.application_workflow (
  application_id uuid primary key, organization_id uuid not null,
  stage text not null default 'screening' check (stage in ('screening','deliberation','interview','decision_ready')),
  discussion_unlocked_at timestamptz,
  contributing_assignment_ids uuid[] not null default '{}', contributing_review_ids uuid[] not null default '{}',
  foreign key(application_id,organization_id) references public.applications(id,organization_id),
  check ((discussion_unlocked_at is null and cardinality(contributing_review_ids)=0) or (discussion_unlocked_at is not null and cardinality(contributing_review_ids)>0))
);
create table public.review_assignments (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null, application_id uuid not null,
  reviewer_id uuid not null, kind text not null default 'screening' check(kind='screening'),
  state text not null default 'active' check(state in ('active','recused','revoked')),
  completed_at timestamptz, created_at timestamptz not null default now(),
  foreign key(application_id,organization_id) references public.applications(id,organization_id),
  foreign key(organization_id,reviewer_id) references public.memberships(organization_id,user_id),
  unique(application_id,reviewer_id,kind), unique(id,application_id,organization_id,reviewer_id)
);
create table public.reviews (
  id uuid primary key default gen_random_uuid(), assignment_id uuid unique not null, application_id uuid not null,
  organization_id uuid not null, reviewer_id uuid not null,
  status text not null default 'draft' check(status in ('draft','submitted')),
  content jsonb not null default '{"criteria":{},"recommendation":""}', revision integer not null default 0,
  author_name text, submitted_at timestamptz, updated_at timestamptz not null default now(),
  foreign key(assignment_id,application_id,organization_id,reviewer_id) references public.review_assignments(id,application_id,organization_id,reviewer_id),
  check ((status='draft' and submitted_at is null) or (status='submitted' and submitted_at is not null and author_name is not null))
);
create table public.audit_events (
  id bigint generated always as identity primary key, organization_id uuid not null references public.organizations(id),
  application_id uuid references public.applications(id), actor_id uuid references auth.users(id),
  event text not null, created_at timestamptz not null default now()
);
create table public.outbox_events (
  id uuid primary key default gen_random_uuid(), deduplication_key text unique not null,
  application_id uuid not null references public.applications(id), kind text not null,
  created_at timestamptz not null default now()
);
create index applications_cycle_submitted on public.applications(cycle_id, submitted_at desc, id);
create index applications_applicant on public.applications(applicant_id);
create index workflow_stage on public.application_workflow(organization_id,stage);
create index assignments_queue on public.review_assignments(reviewer_id,state,application_id);
create index memberships_live on public.memberships(user_id,organization_id) where active;
create index audit_application on public.audit_events(application_id,created_at);

-- Small definer predicates avoid recursive policies. Identity is never a parameter.
create function private.is_staff(org uuid, leads_only boolean default false) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.memberships m where m.organization_id=org and m.user_id=auth.uid() and m.active
    and (not leads_only or m.role in ('owner','lead')));
$$;
create function private.staff_application(app uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.applications a where a.id=app and a.applicant_id<>auth.uid() and a.lifecycle='submitted'
    and private.is_staff(a.organization_id) and (private.is_staff(a.organization_id,true) or exists(
      select 1 from public.review_assignments r where r.application_id=a.id and r.reviewer_id=auth.uid() and r.state='active')));
$$;
create function private.gate_open(app uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.application_workflow w where w.application_id=app and w.discussion_unlocked_at is not null)
    and private.staff_application(app);
$$;

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.cycles enable row level security;
alter table public.cycle_rubrics enable row level security;
alter table public.applications enable row level security;
alter table public.application_workflow enable row level security;
alter table public.review_assignments enable row level security;
alter table public.reviews enable row level security;
alter table public.audit_events enable row level security;
alter table public.outbox_events enable row level security;

create policy public_organizations on public.organizations for select using (true);
create policy public_cycles on public.cycles for select using (state<>'draft' or private.is_staff(organization_id));
create policy own_profile on public.profiles for select to authenticated using(id=auth.uid());
create policy own_profile_update on public.profiles for update to authenticated using(id=auth.uid()) with check(id=auth.uid());
create policy staff_members on public.memberships for select to authenticated using(private.is_staff(organization_id));
create policy staff_rubric on public.cycle_rubrics for select to authenticated using (
  exists(select 1 from public.cycles c where c.id=cycle_id and private.is_staff(c.organization_id)));
create policy application_read on public.applications for select to authenticated using(applicant_id=auth.uid() or private.staff_application(id));
create policy workflow_read on public.application_workflow for select to authenticated using(private.staff_application(application_id));
create policy assignment_read on public.review_assignments for select to authenticated using(private.staff_application(application_id));
create policy review_read on public.reviews for select to authenticated using(
  private.staff_application(application_id) and ((reviewer_id=auth.uid() and exists(
    select 1 from public.review_assignments a where a.id=assignment_id and a.state='active')) or (status='submitted' and private.gate_open(application_id))));
create policy audit_read on public.audit_events for select to authenticated using(private.staff_application(application_id));

revoke all on all tables in schema public from anon, authenticated;
grant select on public.organizations,public.cycles to anon, authenticated;
grant select on public.profiles,public.memberships,public.cycle_rubrics,public.applications,public.application_workflow,public.review_assignments,public.reviews,public.audit_events to authenticated;
grant update(preferred_name) on public.profiles to authenticated;

-- All membership grants (including admin bootstrap) obey the reverse conflict boundary.
create function private.membership_boundary() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.organizations where id=new.organization_id for update;
  if new.active and exists(select 1 from public.applications a where a.organization_id=new.organization_id and a.applicant_id=new.user_id and a.lifecycle<>'withdrawn') then
    raise exception 'Applicant has an active application in this organization';
  end if;
  if tg_op='UPDATE' and old.active and not new.active then
    -- Same lock order as review completion: organization, then application.
    perform 1 from public.applications where id in(select application_id from public.review_assignments where organization_id=new.organization_id and reviewer_id=new.user_id) order by id for update;
    update public.review_assignments set state='revoked' where organization_id=new.organization_id and reviewer_id=new.user_id and state='active';
  end if;
  return new;
end $$;
create trigger membership_boundary before insert or update on public.memberships for each row execute function private.membership_boundary();

create function private.freeze_cycle() returns trigger language plpgsql set search_path='' as $$
begin
  if old.state<>'draft' and (new.form_definition<>old.form_definition or new.subteams<>old.subteams or new.required_review_count<>old.required_review_count or new.organization_id<>old.organization_id or new.deadline<old.deadline or new.state='draft') then
    raise exception 'Published cycle configuration is frozen';
  end if;
  return new;
end $$;
create trigger freeze_cycle before update on public.cycles for each row execute function private.freeze_cycle();
create function private.freeze_rubric() returns trigger language plpgsql set search_path='' as $$
begin
  if exists(select 1 from public.cycles where id=old.cycle_id and state<>'draft') then raise exception 'Published rubric is frozen'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger freeze_rubric before update or delete on public.cycle_rubrics for each row execute function private.freeze_rubric();

create function private.assignment_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare a public.applications; required integer; frozen timestamptz;
begin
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
create trigger assignment_guard before insert or update on public.review_assignments for each row execute function private.assignment_guard();

create function private.immutable_review() returns trigger language plpgsql set search_path='' as $$
begin
  if old.status='submitted' then raise exception 'Submitted reviews are immutable'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger immutable_review before update or delete on public.reviews for each row execute function private.immutable_review();
create function private.immutable_submission() returns trigger language plpgsql set search_path='' as $$
begin
  if old.snapshot is not null and (new.snapshot is distinct from old.snapshot or new.draft<>old.draft or new.applicant_id<>old.applicant_id or new.cycle_id<>old.cycle_id or new.organization_id<>old.organization_id or new.submitted_at<>old.submitted_at or new.lifecycle='draft') then raise exception 'Submitted applications are immutable'; end if;
  return new;
end $$;
create trigger immutable_submission before update on public.applications for each row execute function private.immutable_submission();
create function private.immutable_gate() returns trigger language plpgsql set search_path='' as $$
begin
  if old.discussion_unlocked_at is not null and (new.discussion_unlocked_at is distinct from old.discussion_unlocked_at or new.contributing_assignment_ids<>old.contributing_assignment_ids or new.contributing_review_ids<>old.contributing_review_ids) then raise exception 'Completion record is immutable'; end if;
  return new;
end $$;
create trigger immutable_gate before update on public.application_workflow for each row execute function private.immutable_gate();

create function private.validate_application(c public.cycles, d jsonb, complete boolean) returns void
language plpgsql set search_path='' as $$
declare q jsonb; v jsonb; p text; n integer;
begin
  if jsonb_typeof(d) is distinct from 'object' or pg_column_size(d)>40000 or not d ?& array['preferred_name','graduation_year','major','preferences','answers'] or (d - array['preferred_name','graduation_year','major','preferences','answers'])<>'{}'::jsonb then raise exception 'Invalid application fields'; end if;
  if jsonb_typeof(d->'preferred_name')<>'string' or length(d->>'preferred_name')>100 or jsonb_typeof(d->'major')<>'string' or length(d->>'major')>120 or jsonb_typeof(d->'graduation_year')<>'string' or length(d->>'graduation_year')>4 then raise exception 'Invalid personal details'; end if;
  if jsonb_typeof(d->'preferences')<>'array' or jsonb_array_length(d->'preferences')>3 or jsonb_typeof(d->'answers')<>'object' then raise exception 'Invalid interests or answers'; end if;
  if complete and (length(trim(d->>'preferred_name'))=0 or (d->>'graduation_year') !~ '^20[0-9]{2}$' or jsonb_array_length(d->'preferences')=0) then raise exception 'Complete your name, graduation year and first preference'; end if;
  if (select count(distinct value) from jsonb_array_elements_text(d->'preferences'))<>jsonb_array_length(d->'preferences') then raise exception 'Choose different subteam preferences'; end if;
  for p in select jsonb_array_elements_text(d->'preferences') loop
    if not exists(select 1 from jsonb_array_elements(c.subteams) s where s->>'id'=p) then raise exception 'Unknown subteam'; end if;
  end loop;
  for p in select jsonb_object_keys(d->'answers') loop
    if not exists(select 1 from jsonb_array_elements(c.form_definition) x where x->>'id'=p) then raise exception 'Unknown question'; end if;
  end loop;
  for q in select * from jsonb_array_elements(c.form_definition) loop
    v:=d->'answers'->(q->>'id'); n:=coalesce((q->>'limit')::integer,2000);
    if complete and (q->>'required')::boolean and (v is null or v='null'::jsonb or v='""'::jsonb or v='[]'::jsonb or (jsonb_typeof(v)='string' and length(trim(v#>>'{}'))=0)) then raise exception 'Answer all required questions'; end if;
    if v is not null then
      if q->>'type'='multi_select' then
        if jsonb_typeof(v)<>'array' then raise exception 'Invalid selection'; end if;
        for p in select jsonb_array_elements_text(v) loop if not (q->'options') ? p then raise exception 'Invalid selection'; end if; end loop;
      else
        if jsonb_typeof(v)<>'string' or length(v#>>'{}')>n then raise exception 'Answer exceeds its limit'; end if;
        if q->>'type'='single_select' and v<>'""'::jsonb and not (q->'options') ? (v#>>'{}') then raise exception 'Invalid selection'; end if;
        if q->>'type'='url' and v<>'""'::jsonb and (v#>>'{}') !~ '^https?://[^[:space:]]+$' then raise exception 'Use an http or https URL'; end if;
      end if;
    end if;
  end loop;
end $$;

create function public.start_application(p_cycle_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare c public.cycles; result uuid;
begin
  if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null) then raise exception 'Verified email required'; end if;
  select * into c from public.cycles where id=p_cycle_id;
  if not found then raise exception 'Cycle unavailable'; end if;
  perform 1 from public.organizations where id=c.organization_id for update;
  select id into result from public.applications where cycle_id=c.id and applicant_id=auth.uid();
  if result is not null then return result; end if;
  if c.state<>'open' or clock_timestamp()>=c.deadline then raise exception 'Applications are closed'; end if;
  if private.is_staff(c.organization_id) then raise exception 'Staff cannot apply within their organization'; end if;
  insert into public.applications(organization_id,cycle_id,applicant_id) values(c.organization_id,c.id,auth.uid()) returning id into result;
  return result;
end $$;

create function public.save_application(p_id uuid, p_revision integer, p_data jsonb) returns public.applications
language plpgsql security definer set search_path='' as $$
declare a public.applications; c public.cycles;
begin
  if p_revision is null or p_revision<0 then raise exception 'Invalid revision'; end if;
  select * into a from public.applications where id=p_id and applicant_id=auth.uid() for update;
  if not found then raise exception 'Application unavailable'; end if;
  if a.lifecycle<>'draft' then raise exception 'Application is locked'; end if;
  if a.revision<>p_revision then raise exception 'Revision conflict: reload the saved version'; end if;
  select * into c from public.cycles where id=a.cycle_id;
  perform private.validate_application(c,p_data,false);
  update public.applications set draft=p_data,revision=revision+1,updated_at=clock_timestamp() where id=a.id returning * into a;
  return a;
end $$;

create function public.submit_application(p_id uuid, p_revision integer) returns public.applications
language plpgsql security definer set search_path='' as $$
declare a public.applications; c public.cycles; email text; submitted_time timestamptz;
begin
  if p_revision is null or p_revision<0 then raise exception 'Invalid revision'; end if;
  select * into a from public.applications where id=p_id and applicant_id=auth.uid() for update;
  if not found then raise exception 'Application unavailable'; end if;
  if a.lifecycle='submitted' then return a; end if;
  if a.lifecycle<>'draft' then raise exception 'Application is locked'; end if;
  if a.revision<>p_revision then raise exception 'Revision conflict: reload the saved version'; end if;
  select * into c from public.cycles where id=a.cycle_id;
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

create function public.withdraw_application(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare a public.applications;
begin
  select * into a from public.applications where id=p_id and applicant_id=auth.uid() for update;
  if not found or a.lifecycle='draft' then raise exception 'Submitted application required'; end if;
  if a.lifecycle='withdrawn' then return; end if;
  update public.applications set lifecycle='withdrawn',revision=revision+1,updated_at=clock_timestamp() where id=a.id;
  update public.review_assignments set state='revoked' where application_id=a.id and state='active';
  insert into public.audit_events(organization_id,application_id,actor_id,event) values(a.organization_id,a.id,auth.uid(),'Application withdrawn');
end $$;

create function private.validate_review(rubric jsonb, d jsonb, complete boolean) returns void
language plpgsql set search_path='' as $$
declare c jsonb; v jsonb; k text;
begin
  if jsonb_typeof(d) is distinct from 'object' or not d ?& array['criteria','recommendation'] or (d-array['criteria','recommendation'])<>'{}'::jsonb or jsonb_typeof(d->'criteria')<>'object' or pg_column_size(d)>24000 then raise exception 'Invalid review'; end if;
  if (d->>'recommendation') not in ('','advance','discuss','do_not_advance') or jsonb_typeof(d->'recommendation')<>'string' then raise exception 'Invalid recommendation'; end if;
  if complete and d->>'recommendation'='' then raise exception 'Choose an overall recommendation'; end if;
  for k in select jsonb_object_keys(d->'criteria') loop
    if not exists(select 1 from jsonb_array_elements(rubric) x where x->>'id'=k) then raise exception 'Unknown criterion'; end if;
  end loop;
  for c in select * from jsonb_array_elements(rubric) loop
    v:=d->'criteria'->(c->>'id');
    if complete and (v is null or coalesce(v->>'level','')='' or length(trim(coalesce(v->>'note','')))<10) then raise exception 'Add an assessment and at least 10 characters of supporting evidence for each criterion'; end if;
    if v is not null and (jsonb_typeof(v)<>'object' or (v-array['level','note'])<>'{}'::jsonb or not v ?& array['level','note'] or jsonb_typeof(v->'level')<>'string' or (v->>'level') not in ('','1','2','3','4','not_enough_evidence') or jsonb_typeof(v->'note')<>'string' or length(v->>'note')>2000) then raise exception 'Invalid criterion assessment'; end if;
  end loop;
end $$;

create function public.save_review(p_assignment_id uuid, p_revision integer, p_content jsonb, p_submit boolean default false) returns public.reviews
language plpgsql security definer set search_path='' as $$
declare a public.applications; assignment public.review_assignments; r public.reviews; rubric jsonb; required integer; completed integer; org uuid;
begin
  if p_revision is null or p_revision<0 or p_submit is null then raise exception 'Invalid review revision or submission flag'; end if;
  -- Membership revocation and completion use a consistent lock order.
  select organization_id into org from public.review_assignments where id=p_assignment_id and reviewer_id=auth.uid();
  if org is null then raise exception 'Assignment unavailable'; end if;
  perform 1 from public.organizations where id=org for share;
  select app.* into a from public.applications app join public.review_assignments s on s.application_id=app.id where s.id=p_assignment_id for update of app;
  select * into assignment from public.review_assignments where id=p_assignment_id;
  if not private.staff_application(a.id) or assignment.reviewer_id<>auth.uid() or assignment.state<>'active' or a.lifecycle<>'submitted' then raise exception 'Assignment unavailable'; end if;
  select * into r from public.reviews where assignment_id=assignment.id;
  if r.status='submitted' then
    if p_submit and r.content=p_content then return r; end if;
    raise exception 'Submitted reviews are immutable';
  end if;
  if coalesce(r.revision,0)<>p_revision then raise exception 'Revision conflict: reload the saved version'; end if;
  select definition into rubric from public.cycle_rubrics where cycle_id=a.cycle_id;
  if rubric is null then raise exception 'Rubric unavailable'; end if;
  perform private.validate_review(rubric,p_content,p_submit);
  if r.id is null then
    insert into public.reviews(assignment_id,application_id,organization_id,reviewer_id) values(assignment.id,a.id,a.organization_id,auth.uid()) returning * into r;
  end if;
  update public.reviews set content=p_content,revision=revision+1,updated_at=clock_timestamp(),status=case when p_submit then 'submitted' else 'draft' end,
    submitted_at=case when p_submit then clock_timestamp() else null end,
    author_name=case when p_submit then (select display_name from public.memberships where organization_id=a.organization_id and user_id=auth.uid()) else null end
    where id=r.id returning * into r;
  if p_submit then
    update public.review_assignments set completed_at=r.submitted_at where id=assignment.id;
    select required_review_count into required from public.cycles where id=a.cycle_id;
    select count(distinct reviewer_id) into completed from public.reviews where application_id=a.id and status='submitted';
    if completed=required then
      update public.application_workflow set discussion_unlocked_at=clock_timestamp(),stage='deliberation',
        contributing_assignment_ids=(select array_agg(assignment_id order by assignment_id) from public.reviews where application_id=a.id and status='submitted'),
        contributing_review_ids=(select array_agg(id order by assignment_id) from public.reviews where application_id=a.id and status='submitted')
        where application_id=a.id and discussion_unlocked_at is null;
    end if;
    insert into public.audit_events(organization_id,application_id,actor_id,event) values(a.organization_id,a.id,auth.uid(),'Independent review submitted');
  end if;
  return r;
end $$;

-- PostgREST only exposes public; private helpers have the minimum execution grants.
revoke all on all functions in schema private from public,anon,authenticated;
grant execute on function private.is_staff(uuid,boolean),private.staff_application(uuid),private.gate_open(uuid) to authenticated;
-- Anonymous cycle queries may evaluate this branch even though they cannot be staff.
grant usage on schema private to anon;
grant execute on function private.is_staff(uuid,boolean) to anon;
revoke all on all functions in schema public from public,anon,authenticated;
grant execute on function public.start_application(uuid),public.save_application(uuid,integer,jsonb),public.submit_application(uuid,integer),public.withdraw_application(uuid),public.save_review(uuid,integer,jsonb,boolean) to authenticated;
