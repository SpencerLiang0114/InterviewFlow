import 'server-only';
import { retryDelay, retryMessage } from '@/lib/rate-limit';

export function failure(error: { message: string; code?: string; details?: string } | null): {
  ok: false;
  error: string;
  conflict: boolean;
  retryAfterSeconds?: number;
} {
  const delay = retryDelay(error);
  if (delay) {
    return { ok: false, error: retryMessage(delay), conflict: false, retryAfterSeconds: delay };
  }
  const raw = error?.message ?? 'Unable to save. Please try again.';
  const known =
    /Sign in|Revision conflict|locked|immutable|unavailable|deadline|closed|required|Complete|Answer|Choose|Add an assessment|Applicant|Staff cannot|Invalid|exceeds|different|Unknown|Use an http|frozen|cannot be shortened|cannot be waived/;
  return {
    ok: false,
    error: known.test(raw) ? raw : 'The request could not be completed. Please try again.',
    conflict: raw.includes('Revision conflict'),
  };
}
