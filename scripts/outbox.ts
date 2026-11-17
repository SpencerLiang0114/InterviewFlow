import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database } from '../src/lib/database.types';
import { operationalFailure } from '../src/lib/operational-diagnostics';
import { captureTransport, resendTransport, runNotificationBatch } from './notification-worker';

class WorkerUsageError extends Error {}
const correlationId = randomUUID();

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new WorkerUsageError(`Set ${name} in the worker environment.`);
  return value;
}

function isLoopback(url: URL) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

async function main() {
  const [command, id, ...extra] = process.argv.slice(2);
  if (
    extra.length ||
    (command === 'once' && id !== undefined) ||
    (command === 'retry' && !z.uuid().safeParse(id).success) ||
    (command !== 'once' && command !== 'retry')
  ) {
    throw new WorkerUsageError('Use pnpm worker:once or pnpm worker:retry <event-uuid>.');
  }

  const url = new URL(required('OUTBOX_SUPABASE_URL'));
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url))) {
    throw new WorkerUsageError('Use HTTPS for remote Supabase connections.');
  }
  const db = createClient<Database>(url.href, required('OUTBOX_SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  if (command === 'retry') {
    const { data, error } = await db
      .rpc('retry_outbox_event', { p_id: id })
      .abortSignal(AbortSignal.timeout(10_000));
    if (error) {
      const result = operationalFailure({ operation: 'notification.retry', eventId: id }, error);
      throw new WorkerUsageError(result.error);
    }
    if (!data) throw new WorkerUsageError('This notification is no longer eligible for retry.');
    console.log('Notification queued for retry.');
    return;
  }

  const origin = new URL(required('OUTBOX_APP_ORIGIN'));
  if (origin.href !== `${origin.origin}/`)
    throw new WorkerUsageError('Set OUTBOX_APP_ORIGIN to an origin.');
  const transport = required('OUTBOX_TRANSPORT');
  if (transport === 'capture' && !(isLoopback(url) && isLoopback(origin))) {
    throw new WorkerUsageError('Capture requires local Supabase and application origins.');
  }
  if (transport === 'resend' && (origin.protocol !== 'https:' || isLoopback(origin))) {
    throw new WorkerUsageError('Resend requires a public HTTPS application origin.');
  }
  if (transport !== 'capture' && transport !== 'resend') {
    throw new WorkerUsageError('Set OUTBOX_TRANSPORT to capture or resend.');
  }
  const send =
    transport === 'capture'
      ? captureTransport(process.env.OUTBOX_CAPTURE_DIR || '.outbox-capture')
      : resendTransport(required('RESEND_API_KEY'), required('OUTBOX_FROM'));
  const counts = await runNotificationBatch(db, origin.origin, send, correlationId);
  console.log(
    JSON.stringify({ operation: 'notification.batch', correlation_id: correlationId, ...counts }),
  );
}

main().catch((error: unknown) => {
  // Platform errors may include credentials or request data.
  if (error instanceof WorkerUsageError) {
    console.error(error.message);
  } else {
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        operation: 'notification.batch',
        correlation_id: correlationId,
        category: 'worker_run_failed',
        retry: 'after_investigation',
      }),
    );
  }
  process.exitCode = 1;
});
