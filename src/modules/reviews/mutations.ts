import 'server-only';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { identity } from '@/modules/identity/service';
import { failure } from '@/lib/action-error';
const uuid = z.uuid();
const revision = z.number().int().nonnegative();
import { DISCUSSION_COMMENT_LIMIT, reviewSchema } from '@/lib/domain';
import type { Json } from '@/lib/database.types';
import {
  balanceScreeningAssignments,
  type ScreeningChoice,
  type ScreeningSnapshot,
} from '@/lib/screening-assignments';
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

const comment = z
  .string()
  .trim()
  .min(1)
  .refine((body) => !body.includes('\0') && [...body].length <= DISCUSSION_COMMENT_LIMIT);

export async function postDiscussion(applicationId: string, requestId: string, input: unknown) {
  if (!uuid.safeParse(applicationId).success || !uuid.safeParse(requestId).success)
    return failure({ message: 'Invalid comment request' });
  const parsed = comment.safeParse(input);
  if (!parsed.success)
    return failure({
      message: `Invalid comment. Enter 1 to ${DISCUSSION_COMMENT_LIMIT.toLocaleString('en-US')} characters.`,
    });

  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to post a comment.' });
  const { data: gate, error: gateError } = await db
    .from('application_workflow')
    .select('application_id')
    .eq('application_id', applicationId)
    .not('discussion_unlocked_at', 'is', null)
    .maybeSingle();
  if (gateError) return failure(gateError);
  if (!gate) return failure({ message: 'Discussion unavailable' });

  const { error } = await db.rpc('post_discussion', {
    p_application_id: applicationId,
    p_request_id: requestId,
    p_body: parsed.data,
  });
  if (error) return failure(error);
  revalidatePath(`/review/${applicationId}`);
  return { ok: true as const };
}

export async function closeScreeningAssignment(id: string, state: 'recused' | 'revoked') {
  if (!uuid.safeParse(id).success || (state !== 'recused' && state !== 'revoked'))
    return failure({ message: 'Invalid screening assignment transition' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to manage your assignment.' });
  const { data, error } = await db.rpc('close_screening_assignment', {
    p_assignment_id: id,
    p_state: state,
  });
  if (error) return failure(error);
  if (state === 'revoked') revalidatePath(`/review/${data}`);
  revalidatePath('/workspace');
  return { ok: true as const };
}

const screeningSelection = z.object({
  orgId: uuid,
  cycleId: uuid,
  applicationIds: z.array(uuid).min(1).max(50),
});

export async function previewScreening(orgId: string, cycleId: string, applicationIds: string[]) {
  if (!screeningSelection.safeParse({ orgId, cycleId, applicationIds }).success)
    return failure({ message: 'Choose between 1 and 50 applications to preview.' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to preview assignments.' });
  const { data, error } = await db.rpc('preview_screening_assignments', {
    p_org_id: orgId,
    p_cycle_id: cycleId,
    p_application_ids: applicationIds,
  });
  if (error) return failure(error);
  const snapshot = data as unknown as ScreeningSnapshot;
  return { ok: true as const, data: { snapshot, slots: balanceScreeningAssignments(snapshot) } };
}

const screeningCommit = screeningSelection.extend({
  version: z.string().regex(/^[a-f0-9]{64}$/),
  assignments: z
    .array(z.object({ application_id: uuid, reviewer_id: uuid }))
    .min(1)
    .max(400),
});

export async function commitScreening(
  orgId: string,
  cycleId: string,
  applicationIds: string[],
  version: string,
  assignments: ScreeningChoice[],
) {
  if (!screeningCommit.safeParse({ orgId, cycleId, applicationIds, version, assignments }).success)
    return failure({ message: 'Invalid screening assignments.' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to commit assignments.' });
  const { data, error } = await db.rpc('commit_screening_assignments', {
    p_org_id: orgId,
    p_cycle_id: cycleId,
    p_application_ids: applicationIds,
    p_version: version,
    p_assignments: assignments,
  });
  if (error) return failure(error);
  revalidatePath('/workspace');
  return { ok: true as const, data };
}
