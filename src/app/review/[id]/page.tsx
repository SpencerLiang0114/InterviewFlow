import { z } from 'zod';
import { redirect } from 'next/navigation';
import { reviewWorkspace } from '@/modules/reviews/service';
import { ReviewWorkspace } from '@/components/review-workspace';
import { ActivityTimeline } from '@/components/activity-timeline';
import { database } from '@/lib/supabase/server';
import { activityPage, readActivity } from '@/modules/reviews/activity';
import { Denied } from '@/components/states';
import { staffHref, type SearchParams } from '@/lib/queue';

const scope = z.object({ org: z.uuid(), cycle: z.uuid() });

export const metadata = { title: 'Application review' };

export default async function Review({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const p = await searchParams;
  if (!z.uuid().safeParse(id).success) return <Denied />;
  const pair = scope.safeParse(p);
  if ((p.org !== undefined || p.cycle !== undefined) && !pair.success) return <Denied />;
  const from =
    typeof p.from === 'string' && p.from.split(/[?#]/, 1)[0] === '/workspace' ? p.from : null;
  const query = new URL(from ?? '/workspace', 'http://localhost').searchParams;
  const data = await reviewWorkspace(
    id,
    staffHref(`/review/${id}`, p),
    query,
    pair.data?.org,
    pair.data?.cycle,
  );
  if (!data) return <Denied />;

  query.set('org', data.org.id);
  query.set('cycle', data.cycle.id);
  if (data.myReviews) query.set('tab', 'reviews');
  if (!from && data.queue.page > 1) query.set('page', String(data.queue.page));
  const returnTo = `/workspace?${query}`;
  if (!pair.success || p.from !== returnTo) {
    redirect(
      staffHref(`/review/${id}`, {
        org: data.org.id,
        cycle: data.cycle.id,
        from: returnTo,
        activityPage: p.activityPage,
      }),
    );
  }
  const page = activityPage(p.activityPage);
  const events = await readActivity(await database(), data.org.id, page, id);
  return (
    <ReviewWorkspace
      key={id}
      data={data}
      returnTo={returnTo}
      activity={
        <section
          id="application-activity"
          className="cycle-section"
          aria-labelledby="activity-heading"
        >
          <h2 id="activity-heading">Application activity</h2>
          <ActivityTimeline
            events={events}
            page={page}
            timezone={data.cycle.timezone}
            pageHref={(n) =>
              staffHref(`/review/${id}`, {
                org: data.org.id,
                cycle: data.cycle.id,
                from: returnTo,
                activityPage: String(n),
              }) + '#application-activity'
            }
          />
        </section>
      }
    />
  );
}
