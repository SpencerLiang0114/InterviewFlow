'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { failure } from '@/lib/action-error';
import { identity } from '@/modules/identity/service';
import { questionDefinition } from './model';

const savedVersion = z.object({ id: z.uuid(), revision: z.number().int().positive() });

export async function saveBankQuestion(
  organizationId: string,
  input: unknown,
  version?: { id: string; revision: number },
) {
  const question = questionDefinition.safeParse(input);
  if (
    !z.uuid().safeParse(organizationId).success ||
    !question.success ||
    !savedVersion.optional().safeParse(version).success
  ) {
    return failure({ message: 'Complete the question and include at least one example.' });
  }
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to save the question.' });
  const { data, error } = await db.rpc('save_coding_question', {
    p_org_id: organizationId,
    p_definition: question.data,
    p_question_id: version?.id,
    p_revision: version?.revision,
  });
  if (error) return failure(error);
  revalidatePath('/workspace/questions');
  return { ok: true as const, id: data };
}

const selection = z.union([
  z.object({ saved: savedVersion }),
  z.object({ question: questionDefinition }),
]);

export async function attachCodingQuestion(assignmentId: string, input: unknown) {
  const selected = selection.safeParse(input);
  if (!z.uuid().safeParse(assignmentId).success || !selected.success)
    return failure({ message: 'Choose a saved question or complete a new one.' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to assign a question.' });
  const { data, error } = await db.rpc('assign_coding_question', {
    p_assignment_id: assignmentId,
    ...('saved' in selected.data
      ? { p_question_id: selected.data.saved.id, p_revision: selected.data.saved.revision }
      : { p_new_question: selected.data.question }),
  });
  if (error) return failure(error);
  revalidatePath(`/review/${data}`);
  revalidatePath(`/applications/${data}`);
  if ('question' in selected.data) revalidatePath('/workspace/questions');
  return { ok: true as const };
}

export async function releaseCodingQuestion(assignmentId: string, questionId: string) {
  if (![assignmentId, questionId].every((id) => z.uuid().safeParse(id).success))
    return failure({ message: 'Question unavailable.' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to release the question.' });
  const { data, error } = await db.rpc('release_coding_question', {
    p_assignment_id: assignmentId,
    p_question_id: questionId,
  });
  if (error) return failure(error);
  revalidatePath(`/review/${data}`);
  revalidatePath(`/applications/${data}/coding`);
  return { ok: true as const };
}

export async function enterRoom(applicationId: string) {
  if (!z.uuid().safeParse(applicationId).success) return false;
  const { db, user } = await identity();
  if (!user) return false;
  const { data, error } = await db.rpc('join_interview_room', { p_application_id: applicationId });
  return !error && Boolean(data);
}

export async function roomVersion(id: string, staff: boolean) {
  if (!z.uuid().safeParse(id).success) return '';
  const { db, user } = await identity();
  if (!user) return '';
  if (staff) {
    const [assignment, questions] = await Promise.all([
      db
        .from('interview_assignments')
        .select('id,joined_at,state,submitted_at')
        .eq('id', id)
        .maybeSingle(),
      db
        .from('interview_coding_questions')
        .select('question_id,released_at')
        .eq('assignment_id', id)
        .order('added_at')
        .order('question_id'),
    ]);
    if (assignment.error || questions.error) throw new Error('Interview unavailable');
    if (assignment.data?.state !== 'active' || assignment.data.submitted_at) return '';
    return [
      assignment.data.id,
      assignment.data.joined_at,
      ...questions.data.map((q) => q.question_id + (q.released_at ?? '')),
    ].join('|');
  }
  const [room, questions] = await Promise.all([
    db.rpc('own_interview_room', { p_application_id: id }),
    db.rpc('own_coding_question', { p_application_id: id }).select('question_id'),
  ]);
  if (room.error || questions.error) throw new Error('Interview unavailable');
  return room.data ? [room.data, ...questions.data.map((q) => q.question_id)].join('|') : '';
}
