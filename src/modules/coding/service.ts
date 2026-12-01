import 'server-only';
import type { database } from '@/lib/supabase/server';
import type { CodingPrompt } from './model';
import type { LanguageOptions } from './languages';
import { applicantRoomVersion, staffRoomVersion } from './room-version';

type DB = Awaited<ReturnType<typeof database>>;

export async function listCodingQuestions(db: DB, organizationId: string) {
  const questions: { id: string; revision: number; title: string }[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db
      .from('coding_questions')
      .select('id,revision,title')
      .eq('organization_id', organizationId)
      .order('title')
      .order('id')
      .range(offset, offset + 999);
    if (error) throw new Error('Unable to load the question bank.');
    questions.push(...data);
    if (data.length < 1000) return questions;
  }
}

export async function ownCodingQuestions(db: DB, applicationId: string) {
  const { data, error } = await db.rpc('own_coding_question', { p_application_id: applicationId });
  if (error) throw new Error('Unable to load your coding interview.');
  return data.map((q) => ({
    ...q,
    languages: q.languages as LanguageOptions,
    examples: q.examples as CodingPrompt['examples'],
  }));
}

export async function readRoomVersion(db: DB, applicationId: string, view: 'applicant' | 'staff') {
  if (view === 'staff') {
    const { data, error } = await db
      .from('interview_assignments')
      .select('id,joined_at,interview_coding_questions(question_id,released_at)')
      .eq('application_id', applicationId)
      .eq('state', 'active')
      .is('submitted_at', null)
      .order('added_at', { referencedTable: 'interview_coding_questions' })
      .order('question_id', { referencedTable: 'interview_coding_questions' })
      .maybeSingle();
    if (error) throw new Error('Interview unavailable');
    return data ? staffRoomVersion(data.id, data.joined_at, data.interview_coding_questions) : null;
  }

  const [room, questions] = await Promise.all([
    db.rpc('own_interview_room', { p_application_id: applicationId }),
    db.rpc('own_coding_question', { p_application_id: applicationId }).select('question_id'),
  ]);
  if (room.error || questions.error) throw new Error('Interview unavailable');
  return room.data ? applicantRoomVersion(room.data, questions.data) : null;
}
