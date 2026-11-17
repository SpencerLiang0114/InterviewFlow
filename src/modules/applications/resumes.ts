import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../lib/database.types';
import { RESUME_LIMIT_BYTES, RESUME_LIMIT_MIB, RESUME_TYPE } from '../../lib/resume';

export const resumeBucket = 'application-resumes';

export function resumeObjectName(ownerId: string, applicationId: string, resumeId: string) {
  return `${ownerId}/${applicationId}/${resumeId}.pdf`;
}

const tooLarge = { status: 413, error: `Choose a PDF up to ${RESUME_LIMIT_MIB} MiB.` };
const invalidPdf = { status: 415, error: 'Choose a valid PDF file.' };

export async function readResumeUpload(request: Request) {
  if (Number(request.headers.get('content-length')) > RESUME_LIMIT_BYTES) return tooLarge;
  if (request.headers.get('content-type') !== RESUME_TYPE || !request.body) return invalidPdf;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > RESUME_LIMIT_BYTES) {
        await reader.cancel();
        return tooLarge;
      }
      chunks.push(value);
    }
  } catch {
    return { status: 400, error: 'Upload interrupted. Try again.' };
  } finally {
    reader.releaseLock();
  }

  const bytes = Buffer.concat(chunks, size);
  if (!/^%PDF-(1\.[0-7]|2\.0)[\r\n]/.test(bytes.subarray(0, 9).toString('latin1'))) {
    return invalidPdf;
  }

  // startxref points to either a classic xref table or an xref stream object.
  const trailer = /[\r\n]startxref\s+(\d+)\s+%%EOF[\x00\x09\x0A\x0C\x0D\x20]*$/.exec(
    bytes.subarray(-1024).toString('latin1'),
  );
  const offset = Number(trailer?.[1]);
  if (!Number.isSafeInteger(offset) || offset < 9 || offset >= size) return invalidPdf;
  if (!/^(xref\s|\d+\s+\d+\s+obj\b)/.test(bytes.subarray(offset, offset + 64).toString('latin1'))) {
    return invalidPdf;
  }
  return { bytes };
}

export async function pruneApplicationResumes(db: SupabaseClient<Database>) {
  const { data: names, error } = await db.rpc('orphaned_application_resumes');
  if (error) throw new Error('Unable to find orphaned résumé objects.');
  if (!names.length) return 0;
  const { error: removeError } = await db.storage.from(resumeBucket).remove(names);
  if (removeError) throw new Error('Unable to delete orphaned résumé objects. Retry the sweep.');
  return names.length;
}
