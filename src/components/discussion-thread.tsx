'use client';
import { useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { postDiscussion } from '@/modules/reviews/actions';
import { Button } from '@/components/ui/button';
import { DISCUSSION_COMMENT_LIMIT, formatDate } from '@/lib/domain';
import type { DiscussionPost } from '@/modules/reviews/service';

const limit = DISCUSSION_COMMENT_LIMIT.toLocaleString('en-US');
const lengthError = `Enter 1 to ${limit} characters.`;

export function DiscussionThread({
  applicationId,
  posts,
  timezone,
}: {
  applicationId: string;
  posts: DiscussionPost[] | null;
  timezone: string;
}) {
  const router = useRouter();
  const headingId = useId();
  const fieldId = useId();
  const hintId = useId();
  const errorId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const attempt = useRef<{ body: string; id: string } | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [posted, setPosted] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <section className="discussion-thread" aria-labelledby={headingId}>
      <h2 id={headingId}>Staff discussion</h2>
      {posts === null ? (
        <>
          {pending ? (
            <p role="status">Loading comments…</p>
          ) : (
            <p role="alert" className="error-text">
              Couldn’t load comments.
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => startTransition(() => router.refresh())}
          >
            Try again
          </Button>
        </>
      ) : (
        <>
          {posts.length ? (
            <ol className="discussion-posts" role="list">
              {posts.map((post) => (
                <li key={post.id}>
                  <div className="discussion-byline">
                    <strong>{post.author_name}</strong>
                    <time className="small muted" dateTime={post.created_at}>
                      {formatDate(post.created_at, timezone)}
                    </time>
                  </div>
                  <p>{post.body}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">No comments yet.</p>
          )}
          <form
            method="post"
            aria-label="Add a discussion comment"
            onSubmit={(event) => {
              event.preventDefault();
              if (pending) return;
              const body = draft.trim();
              setPosted(false);
              if (!body || [...body].length > DISCUSSION_COMMENT_LIMIT) {
                setError(lengthError);
                field.current?.focus();
                return;
              }
              setError('');
              const id = attempt.current?.body === body ? attempt.current.id : crypto.randomUUID();
              attempt.current = { id, body };
              startTransition(async () => {
                try {
                  const result = await postDiscussion(applicationId, id, body);
                  if (!result.ok) {
                    setError(result.error);
                    return;
                  }
                  attempt.current = null;
                  setDraft('');
                  setPosted(true);
                } catch {
                  setError('Posting could not be confirmed. Try again to check its status.');
                } finally {
                  field.current?.focus();
                }
              });
            }}
          >
            <label htmlFor={fieldId}>Add a comment</label>
            <span id={hintId} className="small muted">
              {limit} characters max
            </span>
            <textarea
              id={fieldId}
              name="comment"
              ref={field}
              aria-describedby={error ? `${hintId} ${errorId}` : hintId}
              aria-invalid={error === lengthError || undefined}
              required
              readOnly={pending}
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setError('');
                setPosted(false);
              }}
            />
            <Button type="submit" disabled={pending}>
              Post comment
            </Button>
            {error && (
              <p id={errorId} role="alert" className="error-text">
                {error}
              </p>
            )}
            <div role="status">
              {pending ? 'Posting comment…' : posted ? 'Comment posted.' : ''}
            </div>
          </form>
        </>
      )}
    </section>
  );
}
