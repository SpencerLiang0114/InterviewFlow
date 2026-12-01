'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { identity } from '@/modules/identity/service';
import { failure } from '@/lib/action-error';
import { operationalFailure } from '@/lib/operational-diagnostics';
import { decisionOutcomes, decisionTextLimit } from './model';

const draftInput = z.object({
  applicationId: z.uuid(),
  revision: z.number().int().nonnegative(),
  outcome: z.enum(Object.keys(decisionOutcomes)),
  internalRationale: z.string().max(decisionTextLimit),
  applicantMessage: z.string().max(decisionTextLimit),
  acceptedSubteam: z.string().optional(),
});

const selectionInput = z
  .array(
    z.object({
      application_id: z.uuid(),
      revision: z.int().positive(),
      published_version: z.int().nonnegative(),
    }),
  )
  .nonempty();

type PublicationResult = ReturnType<typeof failure> | { ok: true; count: number };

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
  revalidatePath('/workspace');
  revalidatePath('/workspace/decisions');
  return { ok: true as const, revision: data.revision };
}

export async function publishDecisionSelection(
  cycleId: string,
  _previous: PublicationResult | null,
  formData: FormData,
): Promise<PublicationResult> {
  const selection = selectionInput.safeParse(
    formData.getAll('decision').map((value) => {
      if (typeof value !== 'string') return null;
      const [application_id, revision, published_version] = value.split(':');
      return {
        application_id,
        revision: Number(revision),
        published_version: Number(published_version),
      };
    }),
  );
  if (!selection.success) return failure({ message: 'Choose at least one ready decision.' });
  if (!z.uuid().safeParse(cycleId).success)
    return failure({ message: 'Invalid recruitment cycle.' });

  const context = { operation: 'decision.publish', cycleId } as const;
  let count: number;
  try {
    const { db, user } = await identity();
    if (!user) return failure({ message: 'Sign in again to publish decisions.' });
    const { data, error } = await db.rpc('publish_decisions', {
      p_cycle_id: cycleId,
      p_selection: selection.data,
    });
    if (error) return operationalFailure(context, error);
    count = data;
  } catch {
    return operationalFailure(context, null);
  }
  revalidatePath('/workspace/decisions');
  revalidatePath('/workspace');
  revalidatePath('/dashboard');
  revalidatePath('/applications/[id]', 'page');
  revalidatePath('/review/[id]', 'page');
  return { ok: true, count };
}
