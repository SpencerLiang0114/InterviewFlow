import type { SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { link, mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { Database } from '../src/lib/database.types';

type WorkerClient = SupabaseClient<Database>;
type Delivery = Database['public']['Functions']['prepare_outbox_delivery']['Returns'][number];
type Message = { to: string; subject: string; text: string };
type DeliveryResult =
  | { status: 'accepted'; providerEmailId?: string }
  | { status: 'provider_rejected' | 'provider_rate_limited' | 'provider_result_unknown' };
export type Transport = (eventId: string, message: Message) => Promise<DeliveryResult>;

const batchSize = 10;
const requestTimeout = 10_000;

function messageFor(event: Delivery, origin: string): Message {
  switch (event.kind) {
    case 'staff_invitation':
      return {
        to: event.recipient,
        subject: 'InterviewFlow staff invitation',
        text: `Open your staff invitation: ${origin}/invitations/${event.invitation_id}#${event.invitation_token}`,
      };
    case 'application_receipt':
      return {
        to: event.recipient,
        subject: 'Application received',
        text: `We received your application. View your receipt: ${origin}/applications/${event.application_id}`,
      };
    default:
      return {
        to: event.recipient,
        subject: 'Your application decision is available',
        text: `Sign in to view your decision: ${origin}/applications/${event.application_id}`,
      };
  }
}

export async function runNotificationBatch(
  db: WorkerClient,
  origin: string,
  send: Transport,
  correlationId = randomUUID(),
) {
  function diagnostic(
    phase: 'claim' | 'prepare' | 'dispatch' | 'finish',
    category:
      | 'database_error'
      | 'missing_lease'
      | 'delivery_skipped'
      | 'stale_lease'
      | Exclude<DeliveryResult['status'], 'accepted'>,
    retry: 'next_run' | 'after_lease' | 'automatic' | 'check_status',
    eventId?: string,
  ) {
    console.warn(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        operation: 'notification.deliver',
        correlation_id: correlationId,
        event_id: eventId,
        phase,
        category,
        retry,
      }),
    );
  }

  const counts = { claimed: 0, accepted: 0, deferred: 0, failed: 0, skipped: 0 };
  for (let i = 0; i < batchSize; i++) {
    const claim = await db
      .rpc('claim_outbox_event')
      .abortSignal(AbortSignal.timeout(requestTimeout))
      .maybeSingle();
    if (claim.error) {
      diagnostic('claim', 'database_error', 'next_run');
      throw new Error('Notification claim failed.');
    }
    if (!claim.data) break;
    counts.claimed++;
    const { id, lease_token } = claim.data;
    if (!lease_token) {
      diagnostic('claim', 'missing_lease', 'check_status', id);
      counts.failed++;
      continue;
    }

    const delivery = await db
      .rpc('prepare_outbox_delivery', { p_id: id, p_lease_token: lease_token })
      .abortSignal(AbortSignal.timeout(requestTimeout))
      .maybeSingle();
    if (delivery.error) {
      diagnostic('prepare', 'database_error', 'after_lease', id);
      throw new Error('Notification preparation failed.');
    }
    if (!delivery.data) {
      diagnostic('prepare', 'delivery_skipped', 'check_status', id);
      counts.skipped++;
      continue;
    }

    let result: DeliveryResult;
    try {
      result = await send(id, messageFor(delivery.data, origin));
    } catch {
      result = { status: 'provider_result_unknown' };
    }
    const finish = await db
      .rpc('finish_outbox_delivery', {
        p_id: id,
        p_lease_token: lease_token,
        p_result: result.status,
        p_provider_email_id: result.status === 'accepted' ? result.providerEmailId : undefined,
      })
      .abortSignal(AbortSignal.timeout(requestTimeout));
    if (finish.error) {
      diagnostic('finish', 'database_error', 'after_lease', id);
      throw new Error('Notification outcome could not be recorded.');
    }
    if (finish.data === null) {
      diagnostic('finish', 'stale_lease', 'check_status', id);
    } else if (result.status !== 'accepted') {
      diagnostic(
        'dispatch',
        result.status,
        finish.data === 'pending' ? 'automatic' : 'check_status',
        id,
      );
    }
    switch (finish.data) {
      case 'accepted':
        counts.accepted++;
        break;
      case 'pending':
        counts.deferred++;
        break;
      case 'failed':
        counts.failed++;
        break;
      default:
        counts.skipped++;
    }
  }
  return counts;
}

export function resendTransport(apiKey: string, from: string): Transport {
  return async (eventId, message) => {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `interviewflow/${eventId}`,
      },
      body: JSON.stringify({ ...message, from, to: [message.to] }),
      signal: AbortSignal.timeout(requestTimeout),
    });
    if (response.ok) {
      const body = z.object({ id: z.uuid() }).safeParse(await response.json());
      return body.success
        ? { status: 'accepted', providerEmailId: body.data.id }
        : { status: 'provider_result_unknown' };
    }
    await response.body?.cancel();
    if (response.status === 429) return { status: 'provider_rate_limited' };
    if ([400, 401, 403, 404, 422].includes(response.status)) {
      return { status: 'provider_rejected' };
    }
    return { status: 'provider_result_unknown' };
  };
}

export function captureTransport(directory: string): Transport {
  return async (eventId, message) => {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = join(directory, `.${eventId}-${randomUUID()}.tmp`);
    await writeFile(temporary, JSON.stringify(message), { flag: 'wx', mode: 0o600 });
    try {
      // Atomic creation makes replay safe even if a worker crashes after capture.
      await link(temporary, join(directory, `${eventId}.json`));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    } finally {
      await unlink(temporary);
    }
    return { status: 'accepted' };
  };
}
