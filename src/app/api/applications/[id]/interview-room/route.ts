import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { privateJson } from '@/lib/private-json';
import { readRoomVersion } from '@/modules/coding/service';
import { identity } from '@/modules/identity/service';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = request.nextUrl.searchParams.get('view') ?? 'applicant';
  if (!z.uuid().safeParse(id).success || (view !== 'applicant' && view !== 'staff'))
    return privateJson({ error: 'Invalid room request.' }, 400);
  const { db, user } = await identity();
  if (!user) return privateJson({ error: 'Sign in again to view the room.' }, 401);
  try {
    const version = await readRoomVersion(db, id, view);
    return version === null
      ? privateJson({ error: 'Interview unavailable.' }, 404)
      : privateJson({ version });
  } catch {
    return privateJson({ error: 'Unable to load the interview.' }, 503);
  }
}
