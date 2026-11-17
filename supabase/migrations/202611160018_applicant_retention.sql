-- Recover existing closures from lifecycle audit, with a conservative fallback
-- for cycles created in a closed state without a recorded transition.
alter table public.cycles add column closed_at timestamptz;
alter table public.cycles disable trigger freeze_cycle;
alter table public.cycles disable trigger audit_cycle;
update public.cycles c set closed_at = coalesce((
  select min(e.created_at) from public.audit_events e
  where e.cycle_id = c.id and e.details->'after'->>'state' in ('closed', 'archived')
    and coalesce(e.details->'before'->>'state', '') not in ('closed', 'archived')
), statement_timestamp())
where c.state in ('closed', 'archived');
alter table public.cycles enable trigger freeze_cycle;
alter table public.cycles enable trigger audit_cycle;

create function private.track_cycle_closure() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.state in ('closed', 'archived') then
    if tg_op = 'UPDATE' and old.closed_at is not null then
      new.closed_at := old.closed_at;
    else
      new.closed_at := clock_timestamp();
    end if;
  else
    new.closed_at := null;
  end if;
  return new;
end $$;
-- Runs before freeze_cycle so the latter checks the canonical timestamp.
create trigger cycle_track_closure before insert or update on public.cycles
  for each row execute function private.track_cycle_closure();
alter table public.cycles add check ((state in ('closed', 'archived')) = (closed_at is not null));

create or replace function private.freeze_cycle() returns trigger language plpgsql set search_path='' as $$
declare rubric jsonb;
begin
  if old.state='archived' and new is distinct from old then raise exception 'Archived cycle is immutable'; end if;
  if old.state<>'draft' and (new.form_definition<>old.form_definition or new.subteams<>old.subteams or new.required_review_count<>old.required_review_count or new.organization_id<>old.organization_id or new.slug<>old.slug or new.title<>old.title or new.eligibility<>old.eligibility or new.timezone<>old.timezone or new.deadline<old.deadline or new.state='draft') then
    raise exception 'Published cycle configuration is frozen';
  end if;
  if old.state='closed' and new.state not in ('closed','archived') then raise exception 'Invalid cycle transition'; end if;
  if old.state='draft' and new.state<>'draft' then
    if new.state<>'open' then raise exception 'Invalid cycle transition'; end if;
    if new.required_review_count<>2 then raise exception 'Two independent reviews required'; end if;
    perform private.validate_cycle_metadata(to_jsonb(new)-array['id','organization_id','state','revision','form_definition','required_review_count','closed_at']);
    select definition into rubric from public.cycle_rubrics where cycle_id=new.id;
    if rubric is null then raise exception 'Complete the reviewer rubric before publishing'; end if;
    perform private.validate_cycle_definitions(new.form_definition,rubric);
    if jsonb_array_length(new.form_definition)=0 or jsonb_array_length(rubric)=0
      then raise exception 'Complete at least one question and one rubric criterion before publishing'; end if;
  end if;
  return new;
end $$;

-- The server reserves a short upload window before sending a PDF to Storage.
-- Erasure takes the same application lock and waits out ambiguous uploads.
create table private.resume_upload_windows (
  application_id uuid primary key references public.applications(id) on delete cascade,
  expires_at timestamptz not null
);
revoke all on private.resume_upload_windows from public, anon, authenticated, service_role;
create function public.reserve_resume_upload(p_id uuid, p_applicant_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.applications where id = p_id and applicant_id = p_applicant_id
    and lifecycle = 'draft' for update;
  if not found then return false; end if;
  insert into private.resume_upload_windows values (p_id, clock_timestamp() + interval '5 minutes')
    on conflict (application_id) do update set expires_at = excluded.expires_at;
  return true;
end $$;
revoke all on function public.reserve_resume_upload(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reserve_resume_upload(uuid, uuid) to service_role;

-- Server API credentials also use the regular RPCs. Prevent a direct deletion
-- or truncate via their database role from bypassing the scoped erasure path.
revoke delete, truncate on public.applications, public.application_workflow,
  public.review_assignments, public.reviews, public.discussion_posts,
  public.interview_assignments, public.interview_evaluations, public.draft_decisions,
  public.published_decisions, public.audit_events from service_role;

-- Grant this role only to separately authenticated maintenance logins.
do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'interviewflow_retention') then
    create role interviewflow_retention nologin;
  end if;
end $$;
grant usage on schema private to interviewflow_retention;

-- Keep the exact scope until external storage has been emptied. The job is
-- created in the same transaction as the database deletion.
create table private.retention_cleanup (
  application_id uuid primary key,
  organization_id uuid not null,
  applicant_id uuid not null,
  queued_at timestamptz not null default clock_timestamp()
);
revoke all on private.retention_cleanup from public, anon, authenticated, service_role;

create or replace function private.immutable_review() returns trigger
language plpgsql set search_path = '' as $$
declare app_id uuid;
begin
  if old.status = 'submitted' then
    if tg_op = 'DELETE' and current_user = 'postgres' then
      if tg_table_name = 'reviews' then
        app_id := old.application_id;
      else
        select application_id into app_id from public.interview_assignments
          where id = old.assignment_id;
      end if;
      if exists (select 1 from private.retention_cleanup r where r.application_id = app_id)
        then return old;
      end if;
    end if;
    raise exception 'Submitted reviews are immutable';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

-- UTC calendar arithmetic makes the anniversary independent of session timezone.
create function private.retention_due(closed_at timestamptz) returns boolean
language sql stable strict set search_path = '' as $$
  select statement_timestamp() >= ((closed_at at time zone 'UTC') + interval '12 months') at time zone 'UTC';
$$;

create function private.retention_candidates(p_org uuid, p_applicant uuid)
returns table (application_id uuid, organization_id uuid, applicant_id uuid)
language sql stable security definer set search_path = '' as $$
  select a.id, a.organization_id, a.applicant_id
  from public.applications a join public.cycles c on c.id = a.cycle_id
  where (
    (p_org is null and p_applicant is null and private.retention_due(c.closed_at))
    or (a.organization_id = p_org and a.applicant_id = p_applicant)
  )
  order by c.closed_at nulls last, a.id
  limit 25;
$$;

create function private.erase_application(p_id uuid, p_org uuid, p_applicant uuid, p_mode text)
returns text language plpgsql security definer set search_path = '' as $$
declare a public.applications;
begin
  if p_mode is null or p_mode not in ('expired', 'request', 'replay')
    or p_id is null or p_org is null or p_applicant is null then
    raise exception 'Invalid erasure scope';
  end if;
  select * into a from public.applications where id = p_id for update;
  if not found then
    if p_mode = 'replay' then
      insert into private.retention_cleanup values (p_id, p_org, p_applicant)
        on conflict (application_id) do nothing;
    end if;
    return 'absent';
  end if;
  if a.organization_id <> p_org or a.applicant_id <> p_applicant then
    raise exception 'Erasure scope does not match';
  end if;
  if p_mode = 'expired' then
    perform 1 from public.cycles where id = a.cycle_id and private.retention_due(closed_at) for share;
    if not found then return 'ineligible'; end if;
  end if;
  -- Delivery preparation locks the application before reservation. A claimed
  -- event without a dispatch reservation can be deleted immediately.
  if exists (select 1 from public.outbox_events e where e.application_id = a.id
      and e.dispatch_started_at is not null and e.lease_expires_at > clock_timestamp())
    or exists (select 1 from private.resume_upload_windows w where w.application_id = a.id
      and w.expires_at > clock_timestamp()) then
    return 'busy';
  end if;

  insert into private.retention_cleanup values (a.id, a.organization_id, a.applicant_id);
  -- Once the source is locked, delete queued/failed deliveries and their
  -- correlation records before deleting decisions or application evidence.
  with removed as (
    delete from public.outbox_events where application_id = a.id returning provider_email_id
  )
  delete from private.resend_delivery_events d using removed r
    where d.provider_email_id = r.provider_email_id;

  delete from public.audit_events where application_id = a.id;
  delete from public.published_decisions where application_id = a.id;
  delete from public.draft_decisions where application_id = a.id;
  delete from public.interview_evaluations e using public.interview_assignments i
    where e.assignment_id = i.id and i.application_id = a.id;
  delete from public.interview_assignments where application_id = a.id;
  delete from public.discussion_posts where application_id = a.id;
  delete from public.reviews where application_id = a.id;
  delete from public.review_assignments where application_id = a.id;
  delete from public.application_workflow where application_id = a.id;
  delete from public.applications where id = a.id;
  return 'deleted';
end $$;

create function private.retention_pending(p_org uuid, p_applicant uuid, p_id uuid default null)
returns setof private.retention_cleanup
language sql stable security definer set search_path = '' as $$
  select r.* from private.retention_cleanup r
  where ((p_org is null and p_applicant is null)
    or (r.organization_id = p_org and r.applicant_id = p_applicant))
    and (p_id is null or r.application_id = p_id)
  order by queued_at, application_id limit 25;
$$;

create function private.retention_objects(p_id uuid)
returns table (name text)
language sql stable security definer set search_path = '' as $$
  select o.name from private.retention_cleanup r
  join storage.objects o on o.bucket_id = 'application-resumes'
    and starts_with(o.name, r.applicant_id::text || '/' || r.application_id::text || '/')
  where r.application_id = p_id
  order by o.name limit 100;
$$;

create function private.finish_retention_cleanup(p_id uuid) returns boolean
language sql security definer set search_path = '' as $$
  with cleared as (
    delete from private.retention_cleanup where application_id = p_id
      and not exists (select 1 from private.retention_objects(p_id))
    returning 1
  )
  select exists (select 1 from cleared);
$$;

revoke all on function private.track_cycle_closure(), private.retention_due(timestamptz),
  private.retention_candidates(uuid, uuid), private.erase_application(uuid, uuid, uuid, text),
  private.retention_pending(uuid, uuid, uuid), private.retention_objects(uuid),
  private.finish_retention_cleanup(uuid) from public, anon, authenticated, service_role;
grant execute on function private.retention_candidates(uuid, uuid),
  private.erase_application(uuid, uuid, uuid, text), private.retention_pending(uuid, uuid, uuid),
  private.retention_objects(uuid), private.finish_retention_cleanup(uuid) to interviewflow_retention;
