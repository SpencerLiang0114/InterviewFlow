import { createClient } from '@supabase/supabase-js';
import { receiveResendDelivery } from './handler.ts';

Deno.serve((request) => {
  const secret = Deno.env.get('RESEND_WEBHOOK_SECRET');
  const sender = Deno.env.get('RESEND_WEBHOOK_FROM');
  const url = Deno.env.get('SUPABASE_URL');
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
  const key = keys.default ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!secret || !sender || !url || !key) return new Response(null, { status: 503 });

  return receiveResendDelivery(request, secret, sender, async (delivery) => {
    const db = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { error } = await db
      .rpc('record_resend_delivery', delivery)
      .abortSignal(AbortSignal.timeout(10_000));
    return !error;
  });
});
