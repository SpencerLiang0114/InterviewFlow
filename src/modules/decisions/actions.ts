'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { identity } from '@/modules/identity/service';
import { failure } from '@/lib/action-error';
import { decisionOutcomes, decisionTextLimit } from './model';

const draftInput = z.object({
  applicationId: z.uuid(),
  revision: z.number().int().nonnegative(),
  outcome: z.enum(Object.keys(decisionOutcomes)),
  internalRationale: z.string().max(decisionTextLimit),
  applicantMessage: z.string().max(decisionTextLimit),
  acceptedSubteam: z.string().optional(),
});

export async function saveDraftDecision(input: unknown) {
  const parsed = draftInput.safeParse(input);
  if (!parsed.success) return failure({ message: 'Invalid decision draft.' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to save the decision.' });

  const { applicationId, revision, outcome, internalRationale, applicantMessage, acceptedSubteam } =
    parsed.data;
  const { data, error } = await db.rpc('save_draft_decision', {
    p_application_id: applicationId,
    p_revision: revision,
    p_outcome: outcome,
    p_internal_rationale: internalRationale,
    p_applicant_message: applicantMessage,
    p_accepted_subteam: acceptedSubteam,
  });
  if (error) return failure(error);
  revalidatePath(`/review/${applicationId}`);
  revalidatePath('/workspace/decisions');
  return { ok: true as const, revision: data.revision };
}
