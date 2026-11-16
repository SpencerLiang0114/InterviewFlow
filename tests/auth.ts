import { createClient } from '@supabase/supabase-js';
import type { Database } from '../src/lib/database.types';
export const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
export const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const mailpit = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';
export function localOnly() {
  if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname))
    throw new Error('Tests require local Supabase.');
}
export async function inboxCode(email: string, after = 0) {
  for (let n = 0; n < 50; n++) {
    const list = (await fetch(
      `${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
    ).then((r) => r.json())) as {
      messages: { ID: string; Created: string; To: { Address: string }[] }[];
    };
    const message = list.messages?.find(
      (m) => m.To.some((t) => t.Address === email) && new Date(m.Created).getTime() >= after - 1000,
    );
    if (message) {
      const body = (await fetch(`${mailpit}/api/v1/message/${message.ID}`).then((r) =>
        r.json(),
      )) as { Text: string; HTML: string };
      const token = (body.Text || body.HTML).match(/\b(\d{6})\b/)?.[1];
      if (token) return token;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`No OTP received in the local inbox for ${email}.`);
}
export async function login(email: string) {
  localOnly();
  const client = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const since = Date.now();
  const sent = await client.auth.signInWithOtp({ email });
  if (sent.error) throw sent.error;
  const token = await inboxCode(email, since);
  const verified = await client.auth.verifyOtp({ email, token, type: 'email' });
  if (verified.error) throw verified.error;
  return { client, user: verified.data.user! };
}
