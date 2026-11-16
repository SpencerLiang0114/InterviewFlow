import { z } from 'zod';
import { redirect } from 'next/navigation';
import { reviewWorkspace } from '@/modules/reviews/service';
import { ReviewWorkspace } from '@/components/review-workspace';
import { Denied } from '@/components/states';
import { reviewHref, staffHref, type SearchParams } from '@/lib/queue';

const scope = z.object({ org: z.uuid(), cycle: z.uuid() });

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
    redirect(reviewHref(id, data.org.id, data.cycle.id, returnTo));
  }
  return <ReviewWorkspace key={id} data={data} returnTo={returnTo} />;
}
