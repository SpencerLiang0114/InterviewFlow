import { z } from 'zod';
import { privateJson } from '@/lib/private-json';
import { readCodingRunStatus } from '@/modules/coding/judge-service';
import { identity } from '@/modules/identity/service';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return privateJson({ error: 'Invalid coding run.' }, 400);
  const { db, user } = await identity();
  if (!user) return privateJson({ error: 'Sign in again to view the result.' }, 401);
  try {
    const run = await readCodingRunStatus(db, id);
    return run ? privateJson(run) : privateJson({ error: 'Coding run unavailable.' }, 404);
  } catch {
    return privateJson({ error: 'Coding results unavailable. Try again.' }, 503);
  }
}
