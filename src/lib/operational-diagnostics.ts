import { retryDelay, retryMessage } from './rate-limit';

type Context =
  | { operation: 'application.submit'; applicationId?: string }
  | { operation: 'decision.publish'; cycleId?: string }
  | { operation: 'notification.retry'; eventId?: string };

type Category =
  | 'revision_conflict'
  | 'resume_changed'
  | 'rate_limited'
  | 'validation'
  | 'unavailable'
  | 'database_unavailable'
  | 'unexpected';

const validation = new Set([
  'Invalid revision',
  'Invalid application fields',
  'Invalid personal details',
  'Invalid interests or answers',
  'Complete your name, graduation year and first preference',
  'Choose different subteam preferences',
  'Unknown subteam',
  'Unknown question',
  'Answer all required questions',
  'Invalid selection',
  'Answer exceeds its limit',
  'Use an http or https URL',
  'Invalid decision selection',
]);
const unavailable = new Set([
  'Application unavailable',
  'Application is locked',
  'The application deadline has passed',
  'Staff cannot apply within their organization',
  'Verified email required',
  'Decision publication unavailable',
]);
const transient = new Set([
  '40001',
  '40P01',
  '55P03',
  '57014',
  '08000',
  '08006',
  '53300',
  '57P01',
  'PGRST000',
  'PGRST001',
  'PGRST002',
]);

export function operationalFailure(
  context: Context,
  error: { message?: string; code?: string; details?: string } | null,
) {
  const reference = crypto.randomUUID();
  const delay = retryDelay(error);
  const message = error?.message ?? '';
  const code = error?.code ?? '';
  let category: Category = 'unexpected';
  let retry = 'after_investigation';
  let feedback = 'The request could not be completed. Please try again.';

  if (delay && Number.isSafeInteger(delay)) {
    category = 'rate_limited';
    retry = 'after_delay';
    feedback = retryMessage(delay);
  } else if (code === 'IF001') {
    category = 'resume_changed';
    retry = 'after_refresh';
    feedback = 'The résumé selection changed. Review it before submitting.';
  } else if (code === 'P0001' && message.startsWith('Revision conflict:')) {
    category = 'revision_conflict';
    retry = 'after_refresh';
    feedback =
      context.operation === 'decision.publish'
        ? 'Revision conflict: the decision selection changed. Reload the preview before publishing.'
        : 'Revision conflict: reload the saved version.';
  } else if (code === 'P0001' && validation.has(message)) {
    category = 'validation';
    retry = 'after_correction';
    feedback = message;
  } else if (code === 'P0001' && unavailable.has(message)) {
    category = 'unavailable';
    retry = 'none';
    feedback = message;
  } else if (transient.has(code)) {
    category = 'database_unavailable';
    retry = 'after_recovery';
  }

  // Build the payload from known fields. Database messages, details and thrown
  // errors can contain user input and must never be attached to it.
  console.warn(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      operation: context.operation,
      correlation_id: reference,
      application_id: 'applicationId' in context ? context.applicationId : undefined,
      cycle_id: 'cycleId' in context ? context.cycleId : undefined,
      event_id: 'eventId' in context ? context.eventId : undefined,
      category,
      retry,
      retry_after_seconds: category === 'rate_limited' ? delay : undefined,
    }),
  );
  return {
    ok: false as const,
    error: `${feedback} Reference ${reference}.`,
    conflict: category === 'revision_conflict',
    retryAfterSeconds: category === 'rate_limited' ? delay : undefined,
  };
}
