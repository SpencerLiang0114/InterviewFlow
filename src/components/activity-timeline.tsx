import Link from 'next/link';
import { formatDate } from '@/lib/domain';
import { activityPageSize, type readActivity } from '@/modules/reviews/activity';

export function ActivityTimeline({
  events,
  page,
  pageHref,
  timezone,
}: {
  events: Awaited<ReturnType<typeof readActivity>>;
  page: number;
  pageHref: (page: number) => string;
  timezone: string;
}) {
  return (
    <>
      {events.length ? (
        <ol className="decision-preview-list cycle-section" role="list">
          {events.slice(0, activityPageSize).map((event) => (
            <li key={event.reference}>
              <strong>{event.event}</strong>
              <p className="small muted">
                {event.actor} ·{' '}
                <time dateTime={event.occurred_at}>{formatDate(event.occurred_at, timezone)}</time>
              </p>
              <p className="small">
                {event.entity_type} · {event.entity_name ?? event.entity_id}
                {event.entity_version !== null && ` · Version ${event.entity_version}`}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">No activity on this page.</p>
      )}
      {(page > 1 || events.length > activityPageSize) && (
        <nav className="org-switcher" aria-label="Activity pages">
          {page > 1 && <Link href={pageHref(page - 1)}>Newer activity</Link>}
          {events.length > activityPageSize && (
            <Link href={pageHref(page + 1)}>Older activity</Link>
          )}
        </nav>
      )}
    </>
  );
}
