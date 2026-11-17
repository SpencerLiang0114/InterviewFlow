-- The server validates PDF bytes before writing. No browser role has bucket access.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('application-resumes', 'application-resumes', false, 3145728, array['application/pdf']);

alter table public.applications add column resume_id uuid;

create function private.resume_object_name(owner_id uuid, app_id uuid, resume_id uuid)
returns text language sql immutable strict set search_path = '' as $$
  select owner_id::text || '/' || app_id::text || '/' || resume_id::text || '.pdf';
$$;
revoke all on function private.resume_object_name(uuid, uuid, uuid) from public, anon, authenticated;

-- Only the trusted upload route can finalize a validated object or clear the selection.
create function public.set_application_resume(p_id uuid, p_applicant_id uuid, p_resume_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.applications;
begin
  select * into a from public.applications
    where id = p_id and applicant_id = p_applicant_id for update;
  if not found or a.lifecycle <> 'draft' then
    raise exception 'Application is unavailable or locked' using errcode = 'IF002';
  end if;

  if p_resume_id is not null and not exists (
    select 1 from storage.objects o
      where o.bucket_id = 'application-resumes'
        and o.name = private.resume_object_name(a.applicant_id, a.id, p_resume_id)
        and o.created_at > clock_timestamp() - interval '1 hour'
        and o.metadata->>'mimetype' = 'application/pdf'
        and (o.metadata->>'size')::bigint between 1 and 3145728
  ) then
    raise exception 'Invalid or expired résumé object' using errcode = 'IF003';
  end if;

  -- Keep the independent answer-autosave revision. Submission checks both versions.
  update public.applications set resume_id = p_resume_id where id = a.id;
end $$;

-- Candidate selection is bounded. Recheck each reference under the same lock as
-- finalization and submission. Expired objects cannot be selected after this check.
create function public.orphaned_application_resumes()
returns setof text language plpgsql security definer set search_path = '' as $$
declare candidate record; retained_name text;
begin
  for candidate in
    select o.name, parsed.app_id
    from storage.objects o
    cross join lateral (
      select substring(o.name from
        '^[0-9a-f-]{36}/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/[0-9a-f-]{36}[.]pdf$'
      )::uuid as app_id
    ) parsed
    left join public.applications a on a.id = parsed.app_id
    where o.bucket_id = 'application-resumes'
      and o.created_at <= statement_timestamp() - interval '1 hour'
      and o.name is distinct from private.resume_object_name(a.applicant_id, a.id, a.resume_id)
    order by o.created_at, o.name
    limit 100
  loop
    select private.resume_object_name(a.applicant_id, a.id, a.resume_id) into retained_name
      from public.applications a where a.id = candidate.app_id for update;
    if candidate.name is distinct from retained_name then
      return next candidate.name;
    end if;
  end loop;
end $$;

revoke all on function public.set_application_resume(uuid, uuid, uuid),
  public.orphaned_application_resumes() from public, anon, authenticated;
grant execute on function public.set_application_resume(uuid, uuid, uuid),
  public.orphaned_application_resumes() to service_role;

create or replace function private.immutable_submission() returns trigger language plpgsql set search_path='' as $$
begin
  if old.snapshot is not null and (new.snapshot is distinct from old.snapshot or new.draft<>old.draft or new.applicant_id<>old.applicant_id or new.cycle_id<>old.cycle_id or new.organization_id<>old.organization_id or new.resume_id is distinct from old.resume_id or new.submitted_at<>old.submitted_at or new.lifecycle='draft') then raise exception 'Submitted applications are immutable'; end if;
  return new;
end $$;

-- Read the selected pointer under the same row lock that protects the answers.
drop function public.submit_application(uuid, integer);
create function public.submit_application(p_id uuid, p_revision integer, p_resume_id uuid default null) returns public.applications
language plpgsql security definer set search_path='' as $$
declare a public.applications; c public.cycles; email text; submitted_time timestamptz;
begin
  if p_revision is null or p_revision<0 then raise exception 'Invalid revision'; end if;
  select * into a from public.applications where id=p_id and applicant_id=auth.uid() for update;
  if not found then raise exception 'Application unavailable'; end if;
  if a.lifecycle='submitted' then return a; end if;
  if a.lifecycle<>'draft' then raise exception 'Application is locked'; end if;
  if a.revision<>p_revision then raise exception 'Revision conflict: reload the saved version'; end if;
  if a.resume_id is distinct from p_resume_id then
    raise exception 'The résumé selection changed' using errcode = 'IF001';
  end if;
  select * into c from public.cycles where id=a.cycle_id for share;
  if c.state<>'open' or clock_timestamp()>=c.deadline then raise exception 'The application deadline has passed'; end if;
  if private.is_staff(c.organization_id) then raise exception 'Staff cannot apply within their organization'; end if;
  select u.email into email from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null;
  if email is null then raise exception 'Verified email required'; end if;
  perform private.validate_application(c,a.draft,true);
  submitted_time:=clock_timestamp();
  if submitted_time>=c.deadline then raise exception 'The application deadline has passed'; end if;
  update public.applications set lifecycle='submitted',revision=revision+1,submitted_at=submitted_time,updated_at=submitted_time,
    snapshot=a.draft || jsonb_build_object('email',email,'form_definition',c.form_definition,'subteams',c.subteams,'attachments',case when a.resume_id is null then '[]'::jsonb else jsonb_build_array(a.resume_id) end)
    where id=a.id returning * into a;
  insert into public.application_workflow(application_id,organization_id) values(a.id,a.organization_id);
  insert into public.audit_events(organization_id,application_id,actor_id,event) values(a.organization_id,a.id,auth.uid(),'Application submitted');
  insert into public.outbox_events(deduplication_key,application_id,kind) values('receipt:'||a.id,a.id,'application_receipt');
  return a;
end $$;

revoke all on function public.submit_application(uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.submit_application(uuid, integer, uuid) to authenticated;
