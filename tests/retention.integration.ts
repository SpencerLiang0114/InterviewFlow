import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import postgres, { type Sql } from 'postgres';
import { CYCLE, ORG, OTHER_CYCLE, OTHER_ORG } from '../scripts/fixtures';
import type { Database } from '../src/lib/database.types';
import { resumeBucket, resumeObjectName } from '../src/modules/applications/resumes';
import { login, url } from './auth';
import { resumePdf } from './resume-fixture';

const exec = promisify(execFile);

export async function testRetention(sql: Sql, staff: Awaited<ReturnType<typeof login>>) {
  const applicant = await login(`retention-${randomUUID()}@example.test`);
  const applicantId = applicant.user.id;
  const storageKey = process.env.SUPABASE_RESUME_SECRET_KEY!;
  const admin = createClient<Database>(url, storageKey, { auth: { persistSession: false } });
  const bucket = admin.storage.from(resumeBucket);
  const newApplication = async (
    cycle: string,
    org: string,
    lifecycle: string,
    id = randomUUID(),
  ) => {
    const snapshot =
      lifecycle === 'draft'
        ? null
        : sql.json({ email: applicant.user.email!, answers: 'delete me' });
    await sql`insert into public.applications (id, organization_id, cycle_id, applicant_id, lifecycle, snapshot, submitted_at)
      values (${id}, ${org}, ${cycle}, ${applicantId}, ${lifecycle}, ${snapshot}, case when ${lifecycle} <> 'draft' then now() end)`;
    return id;
  };
  const newCycle = async (state: string, age: string) => {
    const id = randomUUID();
    await sql.begin(async (tx) => {
      await tx`alter table public.cycles disable trigger cycle_track_closure`;
      await tx`insert into public.cycles (
          id, organization_id, slug, title, state, deadline, eligibility, subteams, form_definition, closed_at
        ) select ${id}, organization_id, ${id}::text, title, ${state}, now() - interval '2 years',
          eligibility, subteams, form_definition, case when ${state} in ('closed','archived')
            then statement_timestamp() - ${age}::interval end
        from public.cycles where id = ${CYCLE}`;
      await tx`alter table public.cycles enable trigger cycle_track_closure`;
    });
    return id;
  };
  const due = await newApplication(
    await newCycle('closed', '12 months 1 minute'),
    ORG,
    'submitted',
  );
  const draftCycle = await newCycle('closed', '13 months');
  const draft = await newApplication(draftCycle, ORG, 'draft');
  const withdrawn = await newApplication(await newCycle('archived', '13 months'), ORG, 'withdrawn');
  const tooEarly = await newApplication(await newCycle('closed', '11 months'), ORG, 'draft');
  const open = await newApplication(await newCycle('open', '2 years'), ORG, 'draft');
  const other = await newApplication(OTHER_CYCLE, OTHER_ORG, 'draft');
  const retainedFile = resumeObjectName(applicantId, other, randomUUID());
  const selectedResume = randomUUID();
  const selectedFile = resumeObjectName(applicantId, draft, selectedResume);
  const abandonedFile = resumeObjectName(applicantId, draft, randomUUID());
  for (const name of [retainedFile, selectedFile, abandonedFile]) {
    const upload = await bucket.upload(name, resumePdf(name), { contentType: 'application/pdf' });
    assert.equal(upload.error, null);
  }
  assert.equal(
    (
      await admin.rpc('set_application_resume', {
        p_id: draft,
        p_applicant_id: applicantId,
        p_resume_id: selectedResume,
      })
    ).error,
    null,
  );

  const [reviewer] = await sql`select user_id as id from public.memberships
    where organization_id = ${ORG} and role = 'reviewer' and active order by user_id limit 1`;
  const [{ id: assignment }] = await sql`insert into public.review_assignments
    (application_id, organization_id, reviewer_id) values (${due}, ${ORG}, ${reviewer.id}) returning id`;
  const [{ id: submittedReview }] = await sql`insert into public.reviews
    (assignment_id, application_id, organization_id, reviewer_id, status, author_name, submitted_at)
    values (${assignment}, ${due}, ${ORG}, ${reviewer.id}, 'submitted', 'Reviewer', now()) returning id`;
  const [{ id: interview }] = await sql`insert into public.interview_assignments
    (application_id, organization_id, interviewer_id) values (${due}, ${ORG}, ${staff.user.id}) returning id`;
  await sql`insert into public.interview_evaluations values (${interview}, 1, '{"private":"feedback"}', 'submitted', 'Interviewer', now())`;
  await sql`insert into public.application_workflow (application_id, organization_id, stage)
    values (${due}, ${ORG}, 'decision_ready'), (${withdrawn}, ${ORG}, 'screening')`;
  await sql`insert into public.discussion_posts (application_id, organization_id, author_id, author_name, request_id, body)
    values (${due}, ${ORG}, ${staff.user.id}, 'Lead', ${randomUUID()}, 'Private discussion')`;
  await sql`insert into public.audit_events (application_id, organization_id, actor_id, event, details)
    values (${due}, ${ORG}, ${applicantId}, 'Application event', '{"private":"data"}')`;
  await sql`insert into public.draft_decisions values (${due}, 1, 'rejected', null, 'Private reason', 'Thanks')`;
  await sql`insert into public.published_decisions
    (application_id, version, draft_revision, outcome, applicant_message)
    values (${due}, 1, 1, 'rejected', 'Thanks'), (${due}, 2, 2, 'rejected', 'Updated')`;
  const providerId = randomUUID();
  const [{ id: receipt }] = await sql`insert into public.outbox_events
    (deduplication_key, kind, application_id, status, next_attempt_at, failure_summary)
    values (${randomUUID()}, 'application_receipt', ${due}, 'failed', null, 'provider_rejected') returning id`;
  const lease = randomUUID();
  const [{ id: sending }] = await sql`insert into public.outbox_events
    (deduplication_key, kind, application_id, decision_version, status, next_attempt_at, lease_token, lease_expires_at, dispatch_started_at)
    values (${randomUUID()}, 'decision_published', ${due}, 2, 'processing', null, ${lease}, now()+interval '1 minute', now()) returning id`;
  await sql`insert into public.outbox_events
    (deduplication_key, kind, application_id, status, next_attempt_at)
    values (${randomUUID()}, 'application_receipt', ${withdrawn}, 'pending', now())`;
  assert.equal(
    (
      await admin.rpc('record_resend_delivery', {
        p_event_id: randomUUID(),
        p_provider_email_id: providerId,
        p_outcome: 'delivered',
        p_occurred_at: new Date().toISOString(),
      })
    ).error,
    null,
  );

  const [{ exact, before }] = await sql`select
    private.retention_due(((statement_timestamp() at time zone 'UTC') - interval '1 year') at time zone 'UTC') exact,
    private.retention_due(((statement_timestamp() at time zone 'UTC') - interval '1 year' + interval '1 microsecond') at time zone 'UTC') before`;
  assert.equal(exact, true);
  assert.equal(before, false);
  for (const role of ['anon', 'authenticated', 'service_role']) {
    const [privileges] = await sql`select
      has_function_privilege(${role}, 'private.erase_application(uuid,uuid,uuid,text)', 'EXECUTE') can_erase,
      has_function_privilege(${role}, 'private.retention_candidates(uuid,uuid)', 'EXECUTE') can_preview,
      has_table_privilege(${role}, 'private.retention_cleanup', 'INSERT') can_enqueue,
      has_table_privilege(${role}, 'public.applications', 'DELETE') can_delete`;
    assert.deepEqual(
      { ...privileges },
      { can_erase: false, can_preview: false, can_enqueue: false, can_delete: false },
    );
  }
  assert.ok(
    (
      await applicant.client.rpc('reserve_resume_upload', {
        p_id: draft,
        p_applicant_id: applicantId,
      })
    ).error,
  );
  await assert.rejects(sql`delete from public.reviews where id = ${submittedReview}`, /immutable/);
  await assert.rejects(
    sql`delete from public.interview_evaluations where assignment_id = ${interview}`,
    /immutable/,
  );
  for (const app of [tooEarly, open, other]) {
    const [{ status }] = await sql`select private.erase_application(${app},
      ${app === other ? OTHER_ORG : ORG}, ${applicantId}, 'expired') as status`;
    assert.equal(status, 'ineligible');
  }

  const directory = await mkdtemp(join(tmpdir(), 'interviewflow-retention-'));
  const ledger = join(directory, 'ledger.jsonl');
  const loginName = `retention_test_${randomUUID().replaceAll('-', '')}`;
  const loginRole = sql(loginName);
  const password = randomUUID();
  const connection = new URL(process.env.DATABASE_URL!);
  try {
    await sql`create role ${loginRole} nologin`;
    // The test value is a freshly generated UUID. PostgreSQL DDL requires a literal.
    await sql`alter role ${loginRole} login password ${sql.unsafe(`'${password}'`)}`;
    await sql`grant interviewflow_retention to ${loginRole}`;
    connection.username = loginName;
    connection.password = password;
    const operator = postgres(connection.href, { max: 1 });
    try {
      await assert.rejects(operator`select * from public.applications`, /permission denied/);
      await assert.rejects(
        operator`insert into private.retention_cleanup values (${due}, ${ORG}, ${applicantId})`,
        /permission denied/,
      );
    } finally {
      await operator.end();
    }
    const run = async (args: string[], key = storageKey, ledgerPath = ledger) =>
      (
        await exec('pnpm', ['retention', ...args], {
          env: {
            ...process.env,
            RETENTION_DATABASE_URL: connection.href,
            RETENTION_SUPABASE_URL: url,
            RETENTION_STORAGE_SECRET_KEY: key,
            RETENTION_LEDGER_PATH: ledgerPath,
          },
        })
      ).stdout;

    assert.match(await run(['preview']), /candidates: 3/);
    await assert.rejects(readFile(ledger), { code: 'ENOENT' });
    await assert.rejects(run(['run'], storageKey, join(directory, 'missing', 'ledger.jsonl')));
    assert.match(await run(['preview']), /candidates: 3, pendingFiles: 0/);
    assert.equal(
      (await admin.rpc('reserve_resume_upload', { p_id: draft, p_applicant_id: applicantId })).data,
      true,
    );
    assert.match(await run(['run']), /deferred: 2/);
    await sql`update private.resume_upload_windows set expires_at = now() where application_id = ${draft}`;
    assert.equal(
      (
        await admin.rpc('finish_outbox_delivery', {
          p_id: sending,
          p_lease_token: lease,
          p_result: 'accepted',
          p_provider_email_id: providerId,
        })
      ).data,
      'accepted',
    );

    // A Storage error occurs after the database transaction commits and must leave its cleanup job.
    await assert.rejects(run(['run'], 'invalid-storage-credential'));
    assert.deepEqual(
      (await sql`select application_id from private.retention_cleanup`).map(
        (r) => r.application_id,
      ),
      [draft],
    );
    assert.match(await run(['run']), /cleanupCompleted: 1/);
    assert.match(await run(['preview']), /candidates: 0, pendingFiles: 0/);
    assert.match(await run(['run']), /deleted: 0/);
    const ordered = await readFile(ledger, 'utf8');
    assert.equal(ordered.trim().split('\n').length, 3);

    for (const table of [
      'reviews',
      'review_assignments',
      'interview_assignments',
      'discussion_posts',
      'audit_events',
      'draft_decisions',
      'published_decisions',
      'application_workflow',
      'outbox_events',
    ]) {
      assert.equal(
        (
          await sql`select 1 from public.${sql(table)} where application_id in ${sql([due, draft, withdrawn])}`
        ).length,
        0,
      );
    }
    assert.equal(
      (await sql`select 1 from public.interview_evaluations where assignment_id = ${interview}`)
        .length,
      0,
    );
    assert.equal(
      (
        await sql`select 1 from private.resend_delivery_events where provider_email_id = ${providerId}`
      ).length,
      0,
    );
    assert.equal((await admin.rpc('retry_outbox_event', { p_id: receipt })).data, false);
    for (const name of [selectedFile, abandonedFile])
      assert.ok((await bucket.download(name)).error);
    assert.equal((await bucket.download(retainedFile)).error, null);

    assert.match(await run(['request-preview', ORG, applicantId]), /candidates: 2/);
    assert.match(await run(['request', ORG, applicantId]), /deleted: 2/);
    assert.match(await run(['request', ORG, applicantId]), /deleted: 0/);
    assert.deepEqual(
      (await sql`select id from public.applications where applicant_id = ${applicantId}`).map(
        (r) => r.id,
      ),
      [other],
    );
    assert.equal((await bucket.download(retainedFile)).error, null);
    assert.equal((await applicant.client.auth.getUser()).data.user?.id, applicantId);
    await newApplication(draftCycle, ORG, 'draft', draft);
    assert.match(await run(['replay', ORG, applicantId, draft]), /deleted: 1/);
    assert.equal((await sql`select 1 from public.applications where id = ${draft}`).length, 0);
    assert.equal(
      (
        await bucket.upload(abandonedFile, resumePdf('restored file'), {
          contentType: 'application/pdf',
        })
      ).error,
      null,
    );
    assert.match(await run(['replay', ORG, applicantId, draft]), /cleanupCompleted: 1/);
    assert.ok((await bucket.download(abandonedFile)).error);
  } finally {
    await sql`drop role if exists ${loginRole}`;
    await rm(directory, { recursive: true, force: true });
  }
  console.log(
    'PASS retention cutoff, least-privilege operator, workflow erasure, notification cancellation, scoped retry and restore replay',
  );
}
