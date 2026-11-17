import { randomUUID } from 'node:crypto';
import { Webhook } from 'svix';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resendTransport } from '../scripts/notification-worker';
import { receiveResendDelivery } from '../supabase/functions/resend-delivery/handler';

const sender = 'notifications@example.test';
const secret = `whsec_${Buffer.alloc(32, 42).toString('base64')}`;
const signer = new Webhook(secret);
const id = 'msg_notification_test';
const emailId = randomUUID();
const timestamp = new Date();
const baseEvent = {
  type: 'email.bounced',
  created_at: timestamp.toISOString(),
  data: {
    email_id: emailId,
    from: `InterviewFlow <${sender.toUpperCase()}>`,
    to: ['private@example.test'],
    bounce: { message: 'Raw provider diagnostics' },
  },
};

function request(payload: unknown, options: { signedAt?: Date; tamper?: boolean } = {}) {
  const body = JSON.stringify(payload);
  const signedAt = options.signedAt ?? new Date();
  return new Request('https://webhook.example.test/resend-delivery', {
    method: 'POST',
    headers: {
      'svix-id': id,
      'svix-timestamp': String(Math.floor(signedAt.getTime() / 1000)),
      'svix-signature': signer.sign(id, signedAt, body),
    },
    body: options.tamper ? `${body} ` : body,
  });
}

describe('Resend webhook', () => {
  it('passes only verified delivery metadata to storage', async () => {
    const record = vi.fn().mockResolvedValue(true);
    expect((await receiveResendDelivery(request(baseEvent), secret, sender, record)).status).toBe(
      200,
    );
    expect(record).toHaveBeenCalledExactlyOnceWith({
      p_event_id: id,
      p_provider_email_id: emailId,
      p_outcome: 'bounced',
      p_occurred_at: timestamp.toISOString(),
    });
  });

  it('rejects modified, stale, unsigned and malformed requests', async () => {
    const record = vi.fn();
    const requests = [
      request(baseEvent, { tamper: true }),
      request(baseEvent, { signedAt: new Date(Date.now() - 360_000) }),
      request({ ...baseEvent, data: { ...baseEvent.data, email_id: 'invalid' } }),
      new Request('https://webhook.example.test/resend-delivery', { method: 'POST', body: '{}' }),
    ];
    for (const signed of requests) {
      expect((await receiveResendDelivery(signed, secret, sender, record)).status).toBe(400);
    }
    expect(record).not.toHaveBeenCalled();
  });

  it('ignores other senders and event types, and requests redelivery when storage fails', async () => {
    const record = vi.fn().mockResolvedValue(false);
    const otp = request({ ...baseEvent, data: { ...baseEvent.data, from: 'otp@example.test' } });
    expect((await receiveResendDelivery(otp, secret, sender, record)).status).toBe(200);
    expect(
      (await receiveResendDelivery(request({ type: 'email.sent' }), secret, sender, record)).status,
    ).toBe(200);
    expect(record).not.toHaveBeenCalled();
    expect((await receiveResendDelivery(request(baseEvent), secret, sender, record)).status).toBe(
      503,
    );
  });
});

describe('Resend transport', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the existing idempotency key and records the provider acceptance identifier', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ id: emailId }));
    vi.stubGlobal('fetch', fetch);
    const eventId = randomUUID();
    const message = {
      to: 'applicant@example.test',
      subject: 'Application received',
      text: 'Receipt',
    };
    const send = resendTransport('re_test', sender);

    expect(await send(eventId, message)).toEqual({ status: 'accepted', providerEmailId: emailId });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      'https://api.resend.com/emails',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Idempotency-Key': `interviewflow/${eventId}` }),
        body: JSON.stringify({ ...message, from: sender, to: [message.to] }),
      }),
    );
    fetch.mockResolvedValue(Response.json({ id: 'invalid' }));
    expect(await send(eventId, message)).toEqual({ status: 'provider_result_unknown' });
  });
});
