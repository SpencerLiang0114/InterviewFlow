import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import type postgres from 'postgres';
import { CYCLE, ORG, OTHER_CYCLE, OTHER_ORG, draft, id } from '../scripts/fixtures';
import { captureTransport, runNotificationBatch } from '../scripts/notification-worker';
import type { Database, Json } from '../src/lib/database.types';
import { key, login, url } from './auth';

type Session = Awaited<ReturnType<typeof login>>;
type Event = Database['public']['Tables']['outbox_events']['Row'];

function ok<T>(result: { data: T; error: unknown }) {
  assert.equal(result.error, null, JSON.stringify(result.error));
  assert.notEqual(result.data, null);
  return result.data!;
}

export async function testNotificationOutbox(
  sql: ReturnType<typeof postgres>,
  lead: Session,
  reviewer: Session,
  foreignLead: Session,
) {
  const workerKey = process.env.OUTBOX_SUPABASE_SECRET_KEY!;
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const worker = createClient<Database>(url, workerKey, options);
  const otherWorker = createClient<Database>(url, workerKey, options);
  const anon = createClient<Database>(url, key, options);
  const origin = 'http://127.0.0.1:3000';
  const directory = await mkdtemp(join(tmpdir(), 'interviewflow-outbox-'));
  const capture = captureTransport(directory);

  const read = async (id: string) =>
    (await sql<Event[]>`select * from public.outbox_events where id = ${id}`)[0];
  const invite = async () => {
    const email = `outbox-${randomUUID()}@example.test`;
    const { invitation_id, token } = ok(
      await lead.client
        .rpc('create_staff_invitation', {
          p_organization_id: ORG,
          p_email: email,
          p_role: 'reviewer',
        })
        .single(),
    );
    const [event] = await sql<Event[]>`select * from public.outbox_events
      where invitation_id = ${invitation_id}`;
    assert.equal(event.recipient, email);
    assert.equal(event.application_id, null);
    return { id: event.id, invitationId: invitation_id, email, token };
  };
  const prepare = async (id: string, lease: string) => {
    const result = await worker
      .rpc('prepare_outbox_delivery', {
        p_id: id,
        p_lease_token: lease,
      })
      .maybeSingle();
    assert.equal(result.error, null);
    return result.data;
  };
  const forceDue = (id: string) => sql`update public.outbox_events
    set next_attempt_at = clock_timestamp() where id = ${id}`;
  const expireLease = (id: string) => sql`update public.outbox_events
    set lease_expires_at = clock_timestamp() - interval '1 second' where id = ${id}`;
  const retry = (id: string) => worker.rpc('retry_outbox_event', { p_id: id });
  const list = (client: Session['client'], org = ORG, cycle?: string) =>
    client.rpc('list_notification_status', { p_org_id: org, p_cycle_id: cycle });
  const staffRetry = (client: Session['client'], eventId: string, org = ORG, cycle?: string) =>
    client.rpc('retry_cycle_notification', {
      p_org_id: org,
      p_cycle_id: cycle,
      p_event_id: eventId,
    });
  const record = (
    client: typeof worker,
    emailId: string,
    eventId: string,
    outcome: string,
    occurred: number,
  ) =>
    client.rpc('record_resend_delivery', {
      p_event_id: eventId,
      p_provider_email_id: emailId,
      p_outcome: outcome,
      p_occurred_at: new Date(occurred).toISOString(),
    });
  const findInvitation = async (id: string) =>
    ok(await list(lead.client)).find((row) => row.id === id);
  const run = () => runNotificationBatch(worker, origin, capture);
  const submit = async () => {
    const email = `receipt-${randomUUID()}@example.test`;
    const applicant = await login(email);
    const app = ok(await applicant.client.rpc('start_application', { p_cycle_id: CYCLE }));
    const saved = ok(
      await applicant.client.rpc('save_application', {
        p_id: app,
        p_revision: 0,
        p_data: draft(17) as Json,
      }),
    );
    ok(await applicant.client.rpc('submit_application', { p_id: app, p_revision: saved.revision }));
    const [receipt] = await sql<
      Event[]
    >`select * from public.outbox_events where application_id = ${app}`;
    assert.equal(receipt.recipient, email);
    return { app, applicant, receipt };
  };
  const cli = (script: string, ...args: string[]) =>
    execFileSync('pnpm', [script, ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        OUTBOX_SUPABASE_URL: url,
        OUTBOX_SUPABASE_SECRET_KEY: workerKey,
        OUTBOX_APP_ORIGIN: origin,
        OUTBOX_TRANSPORT: 'capture',
        OUTBOX_CAPTURE_DIR: directory,
      },
    });

  try {
    // Keep other integration suites' intents out of these isolated worker runs.
    await sql`update public.outbox_events set next_attempt_at = clock_timestamp() + interval '1 day'
      where status = 'pending'`;
    const first = await invite();
    const second = await invite();
    await assert.rejects(
      sql`insert into public.outbox_events (deduplication_key, invitation_id, kind)
      values (${'duplicate-' + first.id}, ${first.invitationId}, 'staff_invitation')`,
      /duplicate key/,
    );

    for (const client of [anon, lead.client]) {
      assert.ok((await client.from('outbox_events').select('*')).error);
      assert.ok(
        (await client.from('outbox_events').update({ status: 'accepted' }).eq('id', first.id))
          .error,
      );
      assert.ok((await client.rpc('claim_outbox_event')).error);
      assert.ok(
        (
          await client.rpc('prepare_outbox_delivery', {
            p_id: first.id,
            p_lease_token: randomUUID(),
          })
        ).error,
      );
      assert.ok(
        (
          await client.rpc('finish_outbox_delivery', {
            p_id: first.id,
            p_lease_token: randomUUID(),
            p_result: 'accepted',
          })
        ).error,
      );
      assert.ok((await client.rpc('retry_outbox_event', { p_id: first.id })).error);
    }

    const claims = await Promise.all([
      worker.rpc('claim_outbox_event').single(),
      otherWorker.rpc('claim_outbox_event').single(),
    ]);
    const claimed = claims.map(ok);
    assert.deepEqual(new Set(claimed.map((c) => c.id)), new Set([first.id, second.id]));
    assert.deepEqual(ok(await worker.rpc('claim_outbox_event')), []);

    const abandoned = claimed.find((c) => c.id === first.id)!;
    await expireLease(first.id);
    const reclaimer = ok(await otherWorker.rpc('claim_outbox_event').single());
    assert.equal(reclaimer.id, first.id);
    assert.notEqual(reclaimer.lease_token, abandoned.lease_token);
    assert.equal(await prepare(first.id, abandoned.lease_token), null);
    const simultaneous = await Promise.all([
      prepare(first.id, reclaimer.lease_token),
      prepare(first.id, reclaimer.lease_token),
    ]);
    assert.equal(simultaneous.filter(Boolean).length, 1);
    assert.notEqual(simultaneous.find(Boolean)?.invitation_token, first.token);
    // A worker may also crash after preparing a request and before recording its outcome.
    await expireLease(first.id);
    await expireLease(second.id);
    assert.equal((await run()).accepted, 2);
    assert.equal((await read(first.id)).attempt_count, 3);
    assert.equal((await read(second.id)).attempt_count, 2);
    assert.equal((await read(first.id)).uncertain_since, null);
    assert.equal(
      (
        await worker.rpc('finish_outbox_delivery', {
          p_id: first.id,
          p_lease_token: reclaimer.lease_token,
          p_result: 'provider_result_unknown',
        })
      ).data,
      null,
    );
    assert.equal((await read(first.id)).status, 'accepted');

    const capturedInvite = JSON.parse(await readFile(join(directory, `${first.id}.json`), 'utf8'));
    const link = new URL(capturedInvite.text.match(/https?:\/\/\S+/)[0]);
    assert.equal(capturedInvite.to, first.email);
    assert.equal(link.pathname, `/invitations/${first.invitationId}`);
    const invited = await login(first.email);
    const accept = () =>
      invited.client.rpc('accept_staff_invitation', {
        p_invitation_id: first.invitationId,
        p_token: link.hash.slice(1),
      });
    assert.equal(ok(await accept()), ORG);
    assert.match((await accept()).error!.message, /already been accepted/);
    console.log(
      'PASS private outbox, duplicate intents, overlapping workers, crash recovery, and emailed invitation redemption',
    );

    const ambiguous = await invite();
    const warnings: string[] = [];
    const originalWarn = console.warn;
    const correlationId = randomUUID();
    console.warn = (message: string) => warnings.push(message);
    try {
      const ambiguousRun = await runNotificationBatch(
        worker,
        origin,
        async (id, message) => {
          await capture(id, message);
          throw new Error(JSON.stringify(message));
        },
        correlationId,
      );
      assert.equal(ambiguousRun.deferred, 1);
    } finally {
      console.warn = originalWarn;
    }
    assert.equal(warnings.length, 1);
    const { timestamp, ...diagnostic } = JSON.parse(warnings[0]);
    assert.ok(Number.isFinite(Date.parse(timestamp)));
    assert.deepEqual(diagnostic, {
      operation: 'notification.deliver',
      correlation_id: correlationId,
      event_id: ambiguous.id,
      phase: 'dispatch',
      category: 'provider_result_unknown',
      retry: 'automatic',
    });
    assert.equal((await read(ambiguous.id)).failure_summary, 'provider_result_unknown');
    assert.ok((await read(ambiguous.id)).uncertain_since);
    assert.equal((await run()).claimed, 0);
    await forceDue(ambiguous.id);
    assert.match(cli('worker:once'), /"accepted":1/);
    assert.equal((await read(ambiguous.id)).status, 'accepted');
    assert.deepEqual(
      (await readdir(directory)).sort(),
      [first.id, second.id, ambiguous.id].map((id) => `${id}.json`).sort(),
    );

    const aged = await invite();
    assert.equal(
      (
        await runNotificationBatch(worker, origin, async () => ({
          status: 'provider_result_unknown',
        }))
      ).deferred,
      1,
    );
    await forceDue(aged.id);
    assert.equal(
      (await runNotificationBatch(worker, origin, async () => ({ status: 'provider_rejected' })))
        .deferred,
      1,
    );
    assert.ok((await read(aged.id)).uncertain_since);
    await sql`update public.outbox_events set uncertain_since = clock_timestamp() - interval '23 hours',
      next_attempt_at = clock_timestamp() where id = ${aged.id}`;
    assert.equal((await run()).failed, 1);
    assert.equal((await read(aged.id)).failure_summary, 'deduplication_window_expired');
    assert.equal(ok(await retry(aged.id)), false);
    console.log(
      'PASS ambiguous provider success replays once, with a cutoff for stale unknown results',
    );

    const rejected = await invite();
    const reject = () =>
      runNotificationBatch(worker, origin, async () => ({ status: 'provider_rejected' }));
    for (let attempt = 1; attempt <= 5; attempt++) {
      const counts = await reject();
      const event = await read(rejected.id);
      assert.equal(event.attempt_count, attempt);
      assert.equal(event.failure_summary, 'provider_rejected');
      assert.equal(counts[attempt < 5 ? 'deferred' : 'failed'], 1);
      if (attempt < 5) {
        assert.ok(event.next_attempt_at);
        const seconds = (Date.parse(event.next_attempt_at) - Date.now()) / 1_000;
        assert.ok(Math.abs(seconds - 60 * 2 ** (attempt - 1)) < 5);
        assert.equal((await reject()).claimed, 0);
        await forceDue(rejected.id);
      } else {
        assert.equal(event.next_attempt_at, null);
      }
    }
    assert.equal((await read(rejected.id)).status, 'failed');
    assert.match(cli('worker:retry', rejected.id), /queued for retry/);
    assert.equal(ok(await retry(rejected.id)), false);
    assert.equal((await run()).accepted, 1);
    assert.equal((await read(rejected.id)).attempt_count, 1);
    console.log('PASS bounded backoff, exhaustion, and operator retry');

    const tracked = await invite();
    const emailId = randomUUID();
    const eventId = `msg_${randomUUID()}`;
    const now = Date.now();
    for (const client of [anon, lead.client]) {
      assert.ok((await record(client, emailId, eventId, 'bounced', now)).error);
    }
    assert.equal((await record(worker, emailId, eventId, 'bounced', now)).error, null);
    assert.equal(
      (
        await runNotificationBatch(worker, origin, async () => ({
          status: 'accepted',
          providerEmailId: emailId,
        }))
      ).accepted,
      1,
    );
    const bounced = await findInvitation(tracked.id);
    assert.equal(bounced?.status, 'bounced');
    assert.equal(bounced?.can_retry, false);
    assert.equal((await read(tracked.id)).status, 'accepted');
    assert.ok((await read(tracked.id)).accepted_at);
    assert.deepEqual(Object.keys(bounced!).sort(), [
      'can_retry',
      'decision_version',
      'failure_summary',
      'id',
      'kind',
      'recipient',
      'status',
    ]);
    assert.equal((await record(worker, emailId, eventId, 'delivered', now + 1)).error, null);
    assert.equal(
      (await record(worker, emailId, `msg_${randomUUID()}`, 'delivered', now - 1)).error,
      null,
    );
    assert.equal((await findInvitation(tracked.id))?.status, 'bounced');
    assert.equal(
      (
        await sql`select event_id from private.resend_delivery_events where provider_email_id = ${emailId}`
      ).length,
      2,
    );
    assert.equal(ok(await staffRetry(lead.client, tracked.id)), false);
    console.log(
      'PASS acceptance is distinct from bounce, with webhook race, replay and ordering protection',
    );

    const revoked = await invite();
    const claim = ok(await worker.rpc('claim_outbox_event').single());
    assert.equal(claim.id, revoked.id);
    assert.equal(
      (
        await lead.client.rpc('revoke_staff_invitation', {
          p_organization_id: ORG,
          p_invitation_id: revoked.invitationId,
        })
      ).error,
      null,
    );
    assert.equal(await prepare(revoked.id, claim.lease_token), null);
    assert.equal((await read(revoked.id)).status, 'cancelled');
    assert.equal(ok(await retry(revoked.id)), false);

    const expired = await invite();
    const accepted = await invite();
    const deleted = await invite();
    const invitee = await login(accepted.email);
    assert.equal(
      ok(
        await invitee.client.rpc('accept_staff_invitation', {
          p_invitation_id: accepted.invitationId,
          p_token: accepted.token,
        }),
      ),
      ORG,
    );
    await sql`update public.staff_invitations set expires_at = clock_timestamp()
      where id = ${expired.invitationId}`;
    await sql`delete from public.staff_invitations where id = ${deleted.invitationId}`;
    assert.equal(await read(deleted.id), undefined);

    const { app, applicant, receipt } = await submit();
    assert.equal((await applicant.client.rpc('withdraw_application', { p_id: app })).error, null);
    const current = await submit();

    const decisionApp = id('application:58');
    const decisions = await sql<Event[]>`select * from public.outbox_events
      where application_id = ${decisionApp} and kind = 'decision_published' order by decision_version`;
    assert.equal(decisions[0].status, 'cancelled');
    await forceDue(decisions[1].id);
    const counts = await run();
    assert.equal(counts.skipped, 3);
    assert.equal(counts.accepted, 2);
    for (const id of [expired.id, accepted.id, receipt.id]) {
      assert.equal((await read(id)).status, 'cancelled');
    }
    const notice = JSON.parse(await readFile(join(directory, `${decisions[1].id}.json`), 'utf8'));
    assert.deepEqual(notice, {
      to: 'applicant58@example.test',
      subject: 'Your application decision is available',
      text: `Sign in to view your decision: ${origin}/applications/${decisionApp}`,
    });
    const confirmation = JSON.parse(
      await readFile(join(directory, `${current.receipt.id}.json`), 'utf8'),
    );
    assert.deepEqual(confirmation, {
      to: current.receipt.recipient,
      subject: 'Application received',
      text: `We received your application. View your receipt: ${origin}/applications/${current.app}`,
    });

    const retryable = await submit();
    await sql`update public.outbox_events set attempt_count = 4 where id = ${retryable.receipt.id}`;
    assert.equal((await reject()).failed, 1);
    const scoped = ok(await list(lead.client, ORG, CYCLE));
    assert.equal(scoped.find((row) => row.id === retryable.receipt.id)?.can_retry, true);
    assert.equal(scoped.find((row) => row.id === decisions[1].id)?.status, 'accepted');
    assert.ok(!scoped.some((row) => row.kind === 'staff_invitation'));
    assert.deepEqual(ok(await list(lead.client, ORG, OTHER_CYCLE)), []);
    for (const outsider of [reviewer, foreignLead, retryable.applicant]) {
      assert.deepEqual(ok(await list(outsider.client, ORG, CYCLE)), []);
      assert.deepEqual(ok(await list(outsider.client, ORG)), []);
      assert.equal(ok(await staffRetry(outsider.client, retryable.receipt.id, ORG, CYCLE)), false);
    }
    assert.equal(
      ok(await staffRetry(foreignLead.client, retryable.receipt.id, OTHER_ORG, OTHER_CYCLE)),
      false,
    );
    assert.equal(ok(await staffRetry(lead.client, retryable.receipt.id, ORG, OTHER_CYCLE)), false);
    assert.equal(ok(await staffRetry(lead.client, retryable.receipt.id)), false);
    const retries = await Promise.all([
      staffRetry(lead.client, retryable.receipt.id, ORG, CYCLE),
      staffRetry(lead.client, retryable.receipt.id, ORG, CYCLE),
    ]);
    assert.deepEqual(retries.map(ok).sort(), [false, true]);
    assert.equal((await run()).accepted, 1);
    assert.equal((await read(retryable.receipt.id)).attempt_count, 1);
    console.log('PASS scoped notification list and retry across cycles, tenants, and roles');

    await sql.begin(async (tx) => {
      await tx`delete from public.audit_events where application_id = ${app}`;
      await tx`delete from public.application_workflow where application_id = ${app}`;
      await tx`delete from public.applications where id = ${app}`;
    });
    assert.equal(await read(receipt.id), undefined);
    await sql`delete from public.published_decisions
      where application_id = ${decisionApp} and version = ${decisions[1].decision_version}`;
    assert.equal(await read(decisions[1].id), undefined);
    assert.equal((await read(decisions[0].id)).status, 'cancelled');
    console.log('PASS withdrawn, revoked, accepted, expired, superseded, and deleted sources');

    for (let i = 0; i < 11; i++) await invite();
    assert.equal((await run()).accepted, 10);
    assert.equal((await run()).accepted, 1);
    console.log('PASS worker runs are bounded to ten outbox events');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
