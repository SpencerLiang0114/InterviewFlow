create table public.discussion_posts (
  id bigint generated always as identity primary key,
  application_id uuid not null,
  organization_id uuid not null,
  author_id uuid not null,
  author_name text not null,
  request_id uuid not null,
  body text not null check (char_length(body) <= 2000 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (application_id, organization_id) references public.applications(id, organization_id),
  foreign key (organization_id, author_id) references public.memberships(organization_id, user_id),
  unique (application_id, author_id, request_id)
);

create index discussion_posts_thread on public.discussion_posts(application_id, id);

alter table public.discussion_posts enable row level security;
create policy discussion_posts_read on public.discussion_posts
  for select to authenticated using (private.gate_open(application_id));
revoke all on public.discussion_posts from public, anon, authenticated;
grant select on public.discussion_posts to authenticated;

create function public.post_discussion(p_application_id uuid, p_request_id uuid, p_body text)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  org uuid;
  author text;
  post public.discussion_posts;
begin
  select organization_id into org from public.applications
    where id = p_application_id and private.staff_application(id);
  if org is null then raise exception 'Discussion unavailable'; end if;

  -- Match the lock order used by membership changes, reviews, and assignment closures.
  perform 1 from public.organizations where id = org for share;
  perform 1 from public.applications where id = p_application_id for update;
  if not private.gate_open(p_application_id) then
    raise exception 'Discussion unavailable';
  end if;

  p_body := regexp_replace(p_body, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  if p_request_id is null or p_body is null or char_length(p_body) not between 1 and 2000 then
    raise exception 'Invalid comment: enter 1 to 2,000 characters';
  end if;

  select * into post from public.discussion_posts
    where application_id = p_application_id and author_id = actor and request_id = p_request_id;
  if found then
    if post.body <> p_body then raise exception 'Invalid comment: request already used'; end if;
    return post.id;
  end if;

  select display_name into author from public.memberships
    where organization_id = org and user_id = actor;
  insert into public.discussion_posts (application_id, organization_id, author_id, author_name, request_id, body)
    values (p_application_id, org, actor, author, p_request_id, p_body)
    returning id into post.id;
  return post.id;
end $$;

revoke all on function public.post_discussion(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.post_discussion(uuid, uuid, text) to authenticated;
