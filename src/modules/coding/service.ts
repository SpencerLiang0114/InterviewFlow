import 'server-only';
import type { database } from '@/lib/supabase/server';
import type { CodingPrompt } from './model';
import type { LanguageOptions } from './languages';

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
