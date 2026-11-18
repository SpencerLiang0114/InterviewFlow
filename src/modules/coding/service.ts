import 'server-only';
import type { database } from '@/lib/supabase/server';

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
