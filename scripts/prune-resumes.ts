import { createClient } from '@supabase/supabase-js';
import type { Database } from '../src/lib/database.types';
import { pruneApplicationResumes } from '../src/modules/applications/resumes';

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_RESUME_SECRET_KEY;
  if (!url || !key) throw new Error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_RESUME_SECRET_KEY.');
  const db = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const removed = await pruneApplicationResumes(db);
  console.log(`Removed ${removed} orphaned résumé object(s).`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Résumé cleanup failed.');
  process.exitCode = 1;
});
