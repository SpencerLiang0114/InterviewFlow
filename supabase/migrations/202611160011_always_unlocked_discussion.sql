-- Discussion and submitted peer reviews are always available to authorized
-- staff, instead of waiting for all required reviews to be submitted.
-- private.gate_open keeps its name because the reviews and discussion_posts
-- RLS policies and public.post_discussion already call it; it now only
-- checks staff access. discussion_unlocked_at still records when screening
-- completed (stage/contributing reviews), it just no longer gates reads.
create or replace function private.gate_open(app uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.staff_application(app);
$$;
