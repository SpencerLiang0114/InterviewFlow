import { z } from 'zod';
import { reviewWorkspace } from '@/modules/reviews/service';
import { ReviewWorkspace } from '@/components/review-workspace';
import { Denied } from '@/components/states';
import { safeReturnPath } from '@/lib/domain';
export default async function Review({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const { id } = await params;
  const { from } = await searchParams;
  if (!z.uuid().safeParse(id).success) return <Denied />;
  const data = await reviewWorkspace(id);
  if (!data) return <Denied />;
  const returnTo = safeReturnPath(from, '/workspace?tab=reviews');
  return (
    <ReviewWorkspace
      key={id}
      data={data}
      returnTo={returnTo.startsWith('/workspace') ? returnTo : '/workspace?tab=reviews'}
    />
  );
}
