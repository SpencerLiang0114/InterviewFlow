import { identity } from '@/modules/identity/service';
import { z } from 'zod';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, user } = await identity();
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!user || !z.uuid().safeParse(id).success)
    return Response.json({ error: 'Interview unavailable' }, { status: 403, headers });
  const { data, error } = await db
    .from('interview_assignments')
    .select(
      'spoken_questions,spoken_questions_revision,spoken_notes,spoken_notes_revision,submitted_at,state,interviewer_id',
    )
    .eq('id', id)
    .maybeSingle();
  if (error) return Response.json({ error: 'Unable to load notes' }, { status: 503, headers });
  if (!data) return Response.json({ error: 'Interview unavailable' }, { status: 403, headers });
  if (data.submitted_at) {
    const evaluation = await db
      .from('interview_evaluations')
      .select('spoken_questions,spoken_notes')
      .eq('assignment_id', id)
      .maybeSingle();
    if (evaluation.error || !evaluation.data)
      return Response.json({ error: 'Interview unavailable' }, { status: 403, headers });
    data.spoken_questions = evaluation.data.spoken_questions;
    data.spoken_notes = evaluation.data.spoken_notes;
  }
  return Response.json(
    {
      ...data,
      editable: data.interviewer_id === user.id && data.state === 'active' && !data.submitted_at,
    },
    { headers },
  );
}
