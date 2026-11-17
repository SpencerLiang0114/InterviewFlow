import { Webhook } from 'svix';
import { z } from 'zod';

const outcomes = {
  'email.delivered': 'delivered',
  'email.bounced': 'bounced',
  'email.failed': 'failed',
  'email.suppressed': 'suppressed',
} as const;

const event = z.object({
  created_at: z.iso.datetime({ offset: true }),
  data: z.object({ email_id: z.uuid(), from: z.string() }),
});

type Delivery = {
  p_event_id: string;
  p_provider_email_id: string;
  p_outcome: (typeof outcomes)[keyof typeof outcomes];
  p_occurred_at: string;
};

export async function receiveResendDelivery(
  request: Request,
  secret: string,
  sender: string,
  record: (delivery: Delivery) => Promise<boolean>,
): Promise<Response> {
  if (request.method !== 'POST')
    return new Response(null, { status: 405, headers: { Allow: 'POST' } });

  const id = request.headers.get('svix-id');
  if (!id || id.length > 255) return new Response(null, { status: 400 });

  let payload: unknown;
  try {
    const body = await request.text();
    new Webhook(secret).verify(body, Object.fromEntries(request.headers));
    payload = JSON.parse(body);
  } catch {
    return new Response(null, { status: 400 });
  }

  const type = z.object({ type: z.string() }).safeParse(payload);
  if (!type.success) return new Response(null, { status: 400 });
  if (!Object.hasOwn(outcomes, type.data.type)) return new Response(null, { status: 200 });

  const parsed = event.safeParse(payload);
  if (!parsed.success) return new Response(null, { status: 400 });
  const { created_at, data } = parsed.data;
  const from = (data.from.match(/<([^<>]+)>\s*$/)?.[1] ?? data.from).trim().toLowerCase();
  if (from !== sender.trim().toLowerCase()) return new Response(null, { status: 200 });

  const recorded = await record({
    p_event_id: id,
    p_provider_email_id: data.email_id,
    p_outcome: outcomes[type.data.type as keyof typeof outcomes],
    p_occurred_at: created_at,
  });
  return new Response(null, { status: recorded ? 200 : 503 });
}
