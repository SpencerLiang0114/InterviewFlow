import 'server-only';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { identity } from '@/modules/identity/service';
import { failure } from '@/lib/action-error';
import { operationalFailure } from '@/lib/operational-diagnostics';
const uuid = z.uuid();
const revision = z.number().int().nonnegative();
import { redirect } from 'next/navigation';
import { draftSchema } from '@/lib/domain';
import type { Json } from '@/lib/database.types';
export async function startApplication(cycleId: string) {
  const { db, user } = await identity();
  if (!user) return { ok: false as const, error: 'Sign in to start your application.' };
  if (!uuid.safeParse(cycleId).success) return { ok: false as const, error: 'Cycle unavailable.' };
  const { data, error } = await db.rpc('start_application', { p_cycle_id: cycleId });
  if (error) return failure(error);
  revalidatePath('/dashboard');
  redirect(`/applications/${data}`);
}

export async function saveApplication(id: string, version: number, input: unknown) {
  const parsed = draftSchema.safeParse(input);
  if (!uuid.safeParse(id).success || !revision.safeParse(version).success || !parsed.success)
    return failure({ message: 'Invalid application fields' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to save your work.' });
  const { data, error } = await db.rpc('save_application', {
    p_id: id,
    p_revision: version,
    p_data: parsed.data as Json,
  });
  if (error) return failure(error);
  revalidatePath(`/applications/${id}`);
  return { ok: true as const, data: { revision: data.revision, updatedAt: data.updated_at } };
}

export async function submitApplication(id: string, version: number, resumeId: string | null) {
  if (
    !uuid.safeParse(id).success ||
    !revision.safeParse(version).success ||
    (resumeId !== null && !uuid.safeParse(resumeId).success)
  )
    return failure({ message: 'Invalid application' });
  const context = { operation: 'application.submit', applicationId: id } as const;
  let submittedId: string;
  try {
    const { db, user } = await identity();
    if (!user) return failure({ message: 'Sign in again to submit.' });
    const { data, error } = await db.rpc('submit_application', {
      p_id: id,
      p_revision: version,
      ...(resumeId ? { p_resume_id: resumeId } : {}),
    });
    if (error) {
      const result = operationalFailure(context, error);
      if (error.code !== 'IF001') return result;
      const draft = await loadApplicationDraft(id);
      return draft.ok ? { ...result, resumeId: draft.data.resume_id } : result;
    }
    submittedId = data.id;
  } catch {
    return operationalFailure(context, null);
  }
  revalidatePath(`/applications/${id}`);
  revalidatePath('/dashboard');
  return { ok: true as const, data: { id: submittedId } };
}

export async function withdrawApplication(id: string) {
  if (!uuid.safeParse(id).success) return failure({ message: 'Application unavailable' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to withdraw.' });
  const { error } = await db.rpc('withdraw_application', { p_id: id });
  if (error) return failure(error);
  revalidatePath(`/applications/${id}`);
  revalidatePath('/dashboard');
  return { ok: true as const };
}

export async function loadApplicationDraft(id: string) {
  if (!uuid.safeParse(id).success) return failure({ message: 'Application unavailable' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Application unavailable' });
  const { data, error } = await db
    .from('applications')
    .select('draft,revision,updated_at,lifecycle,resume_id')
    .eq('id', id)
    .eq('applicant_id', user.id)
    .single();
  if (error || data.lifecycle !== 'draft')
    return failure({ message: 'Application is locked or unavailable' });
  return { ok: true as const, data };
}
