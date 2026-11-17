import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import type postgres from 'postgres';
import type { Database } from '../src/lib/database.types';
import { CYCLE, OTHER_CYCLE } from '../scripts/fixtures';
import { inboxCode, key, login, url } from './auth';

export async function testRateLimits(sql: ReturnType<typeof postgres>) {
  const email = `rate-limit-${randomUUID()}@example.test`;
  const first = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  assert.equal((await first.auth.signInWithOtp({ email })).error, null);
  const direct = await fetch(`${url}/auth/v1/otp`, {
    method: 'POST',
    headers: {
      apikey: key,
      'Content-Type': 'application/json',
      'X-Forwarded-For': '192.0.2.21',
      'Sb-Forwarded-For': '192.0.2.22',
    },
    body: JSON.stringify({ email: email.toUpperCase() }),
  });
  assert.equal(direct.status, 429);
  await wait(1_100);
  const sentAt = Date.now();
  assert.equal((await first.auth.signInWithOtp({ email })).error, null);
  const verified = await first.auth.verifyOtp({
    email,
    token: await inboxCode(email, sentAt),
    type: 'email',
  });
  assert.equal(verified.error, null);
  await wait(1_100);
  const second = await login(email);
  assert.equal(verified.data.user?.id, second.user.id);

  assert.ok(
    (await first.rpc('take_otp_rate_limit', { p_operation: 'otp_verify', p_email: email })).error,
  );

  const other = await second.client.auth.getSession();
  const tokens = [verified.data.session!.access_token, other.data.session!.access_token];
  assert.ok(tokens[0] !== tokens[1], 'expected independently issued sessions');
  const start = (index: number) =>
    fetch(`${url}/rest/v1/rpc/start_application`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${tokens[index % tokens.length]}`,
        'Content-Type': 'application/json',
        'X-Forwarded-For': `192.0.2.${index + 1}`,
        'X-User-Id': randomUUID(),
      },
      body: JSON.stringify({ p_cycle_id: CYCLE }),
    });
  const requests = await Promise.all(Array.from({ length: 18 }, (_, index) => start(index)));
  const admitted = requests.filter((response) => response.status === 200);
  const limited = requests.filter((response) => response.status === 429);
  assert.equal(admitted.length, 12);
  assert.equal(limited.length, 6);
  const ids = await Promise.all(admitted.map((response) => response.json()));
  assert.equal(new Set(ids).size, 1);
  for (const response of limited) {
    const seconds = Number(response.headers.get('Retry-After'));
    assert.ok(seconds > 0 && seconds <= 600);
    assert.equal((await response.json()).details, String(seconds));
  }
  assert.equal((await first.rpc('start_application', { p_cycle_id: OTHER_CYCLE })).status, 429);

  const subject = second.user.id;
  await sql`update private.rate_limit_buckets set expires_at = clock_timestamp() + interval '1 second'
    where operation = 'application_start' and subject = sha256(convert_to(${subject}, 'UTF8'))`;
  await wait(1_100);
  assert.equal((await start(0)).status, 200);

  const admin = createClient<Database>(url, process.env.SUPABASE_RESUME_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const reservation = { p_id: ids[0], p_applicant_id: subject };
  assert.ok((await first.rpc('reserve_resume_upload', reservation)).error);
  const uploads = await Promise.all(
    Array.from({ length: 8 }, () => admin.rpc('reserve_resume_upload', reservation)),
  );
  assert.equal(uploads.filter(({ data }) => data === true).length, 6);
  assert.equal(uploads.filter(({ status }) => status === 429).length, 2);

  const [{ active }] = await sql`select active from cron.job
    where jobname = 'expire-interviewflow-rate-limits'`;
  assert.ok(active);
  console.log(
    'PASS direct Auth cooldown and recovery, shared RPC limits, upload authorization, expiry, and scheduled cleanup',
  );
}
