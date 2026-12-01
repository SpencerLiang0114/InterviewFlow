import { identity } from '@/modules/identity/service';
import { privateJson } from '@/lib/private-json';
import { z } from 'zod';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, user } = await identity();
  if (!user || !z.uuid().safeParse(id).success)
    return privateJson({ error: 'Interview unavailable' }, 403);
  const { data, error } = await db
    .from('interview_assignments')
    .select(
      'spoken_questions,spoken_questions_revision,spoken_notes,spoken_notes_revision,submitted_at,state,interviewer_id',
    )
    .eq('id', id)
    .maybeSingle();
  if (error) return privateJson({ error: 'Unable to load notes' }, 503);
  if (!data) return privateJson({ error: 'Interview unavailable' }, 403);
  if (data.submitted_at) {
    const evaluation = await db
      .from('interview_evaluations')
      .select('spoken_questions,spoken_notes')
      .eq('assignment_id', id)
      .maybeSingle();
    if (evaluation.error || !evaluation.data)
      return privateJson({ error: 'Interview unavailable' }, 403);
    data.spoken_questions = evaluation.data.spoken_questions;
    data.spoken_notes = evaluation.data.spoken_notes;
  }
  return privateJson({
    ...data,
    editable: data.interviewer_id === user.id && data.state === 'active' && !data.submitted_at,
  });
}
