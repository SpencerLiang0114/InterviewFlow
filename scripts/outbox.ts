import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database } from '../src/lib/database.types';
import { retryDelay, retryMessage } from '../src/lib/rate-limit';
import { captureTransport, resendTransport, runNotificationBatch } from './notification-worker';

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in the worker environment.`);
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
    throw new Error('Use pnpm worker:once or pnpm worker:retry <event-uuid>.');
  }

  const url = new URL(required('OUTBOX_SUPABASE_URL'));
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url))) {
    throw new Error('Use HTTPS for remote Supabase connections.');
  }
  const db = createClient<Database>(url.href, required('OUTBOX_SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  if (command === 'retry') {
    const { data, error } = await db
      .rpc('retry_outbox_event', { p_id: id })
      .abortSignal(AbortSignal.timeout(10_000));
    const delay = retryDelay(error);
    if (delay) throw new Error(retryMessage(delay));
    if (error) throw new Error('Notification retry failed.');
    if (!data) throw new Error('This notification is no longer eligible for retry.');
    console.log('Notification queued for retry.');
    return;
  }

  const origin = new URL(required('OUTBOX_APP_ORIGIN'));
  if (origin.href !== `${origin.origin}/`) throw new Error('Set OUTBOX_APP_ORIGIN to an origin.');
  const transport = required('OUTBOX_TRANSPORT');
  if (transport === 'capture' && !(isLoopback(url) && isLoopback(origin))) {
    throw new Error('Capture requires local Supabase and application origins.');
  }
  if (transport === 'resend' && (origin.protocol !== 'https:' || isLoopback(origin))) {
    throw new Error('Resend requires a public HTTPS application origin.');
  }
  if (transport !== 'capture' && transport !== 'resend') {
    throw new Error('Set OUTBOX_TRANSPORT to capture or resend.');
  }
  const send =
    transport === 'capture'
      ? captureTransport(process.env.OUTBOX_CAPTURE_DIR || '.outbox-capture')
      : resendTransport(required('RESEND_API_KEY'), required('OUTBOX_FROM'));
  console.log(await runNotificationBatch(db, origin.origin, send));
}

main().catch((error: unknown) => {
  // Invalid URLs from the platform can include raw input. Print only errors we construct.
  console.error(
    error instanceof Error && error.constructor === Error
      ? error.message
      : 'Notification worker failed. Check its configuration and connectivity.',
  );
  process.exitCode = 1;
});
