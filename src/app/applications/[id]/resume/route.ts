import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { identity } from '@/modules/identity/service';
import { serverAdmin } from '@/lib/supabase/admin';
import { retryDelay, retryMessage } from '@/lib/rate-limit';
import { RESUME_TYPE } from '@/lib/resume';
import { readResumeUpload, resumeBucket, resumeObjectName } from '@/modules/applications/resumes';

const headers = { 'Cache-Control': 'private, no-store' };
const unavailable = 'Résumé unavailable.';
const retry = 'Résumé storage is temporarily unavailable. Try again.';

function fail(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return fail(unavailable, 404);
  const { db, user } = await identity();
  if (!user) return fail(unavailable, 404);

  // The same RLS policy as the application document checks live membership,
  // assignments and lifecycle on every download.
  const { data: app, error } = await db
    .from('applications')
    .select('id,applicant_id,resume_id')
    .eq('id', id)
    .maybeSingle();
  if (error) return fail(retry, 503);
  if (!app?.resume_id) return fail(unavailable, 404);

  const admin = serverAdmin();
  if (!admin) return fail(retry, 503);
  const { data: file, error: downloadError } = await admin.storage
    .from(resumeBucket)
    .download(resumeObjectName(app.applicant_id, app.id, app.resume_id));
  if (downloadError) return fail(retry, 503);

  return new Response(file, {
    headers: {
      ...headers,
      'Content-Type': RESUME_TYPE,
      'Content-Disposition': 'attachment; filename="resume.pdf"',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function changeResume(request: Request, { params }: Context) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return fail(unavailable, 404);
  const { db, user } = await identity();
  if (!user) return fail('Sign in again to edit your résumé.', 401);

  const { data: app, error } = await db
    .from('applications')
    .select('id,lifecycle')
    .eq('id', id)
    .eq('applicant_id', user.id)
    .maybeSingle();
  if (error) return fail(retry, 503);
  if (!app) return fail(unavailable, 404);
  if (app.lifecycle !== 'draft') return fail('This application is locked.', 409);

  const admin = serverAdmin();
  if (!admin) return fail(retry, 503);
  let resumeId: string | null = null;
  if (request.method === 'POST') {
    const upload = await readResumeUpload(request);
    if ('error' in upload) return fail(upload.error, upload.status);
    const reservation = await admin.rpc('reserve_resume_upload', {
      p_id: app.id,
      p_applicant_id: user.id,
    });
    const delay = retryDelay(reservation.error);
    if (delay) {
      return Response.json(
        { error: retryMessage(delay) },
        { status: 429, headers: { ...headers, 'Retry-After': String(delay) } },
      );
    }
    if (reservation.error) return fail(retry, 503);
    if (!reservation.data) return fail('This application is locked.', 409);
    resumeId = randomUUID();
    const { error: storageError } = await admin.storage
      .from(resumeBucket)
      .upload(resumeObjectName(user.id, app.id, resumeId), upload.bytes, {
        contentType: RESUME_TYPE,
        cacheControl: '0',
        upsert: false,
      });
    if (storageError) return fail(retry, 503);
    if (request.signal.aborted) return fail('Upload interrupted. Try again.', 400);
  }

  const { error: selectionError } = await admin.rpc('set_application_resume', {
    p_id: app.id,
    p_applicant_id: user.id,
    ...(resumeId ? { p_resume_id: resumeId } : {}),
  });
  if (selectionError?.code === 'IF002') return fail('This application is locked.', 409);
  if (selectionError) return fail(retry, 503);
  return Response.json({ resumeId }, { headers });
}

export { changeResume as POST, changeResume as DELETE };
