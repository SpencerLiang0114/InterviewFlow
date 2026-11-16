import 'server-only';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { identity } from '@/modules/identity/service';
import { failure } from '@/lib/action-error';
const uuid = z.uuid();
const revision = z.number().int().nonnegative();
import { reviewSchema } from '@/lib/domain';
import type { Json } from '@/lib/database.types';
export async function saveReview(
  assignmentId: string,
  version: number,
  input: unknown,
  submit = false,
) {
  const parsed = reviewSchema.safeParse(input);
  if (
    !uuid.safeParse(assignmentId).success ||
    !revision.safeParse(version).success ||
    !parsed.success ||
    typeof submit !== 'boolean'
  )
    return failure({ message: 'Invalid review' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to save your work.' });
  const { data, error } = await db.rpc('save_review', {
    p_assignment_id: assignmentId,
    p_revision: version,
    p_content: parsed.data as Json,
    p_submit: submit,
  });
  if (error) return failure(error);
  revalidatePath(`/review/${data.application_id}`);
  if (submit) revalidatePath('/workspace');
  return { ok: true as const, data: { revision: data.revision, updatedAt: data.updated_at } };
}

export async function loadReviewDraft(id: string) {
  if (!uuid.safeParse(id).success) return failure({ message: 'Assignment unavailable' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Assignment unavailable' });
  const { data, error } = await db
    .from('reviews')
    .select('content,revision,updated_at,status')
    .eq('assignment_id', id)
    .eq('reviewer_id', user.id)
    .single();
  if (error || data.status !== 'draft')
    return failure({ message: 'Review is locked or unavailable' });
  return { ok: true as const, data };
}
