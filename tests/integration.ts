import assert from 'node:assert/strict';
import { testCycleManagement } from './cycles.integration';
import { testStaffManagement } from './staff.integration';
import { testStaffInvitations } from './invitations.integration';
import { testCodingQuestions } from './coding-questions.integration';
import { testInterviews } from './interviews.integration';
import { testDecisions } from './decisions.integration';
import { testDecisionEmails } from './decision-emails.integration';
import { testNotificationOutbox } from './outbox.integration';
import { testStaffQueue } from './queue.integration';
import { testRetention } from './retention.integration';
import { testApplicationResumes } from './resumes.integration';
import { testScreeningAssignments } from './screening-assignments.integration';
import { testRateLimits } from './rate-limits.integration';
import postgres from 'postgres';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { login, localOnly, url, key } from './auth';
import {
  ORG,
  OTHER_ORG,
  CYCLE,
  OTHER_CYCLE,
  id,
  draft,
  review,
  questions,
  subteams,
} from '../scripts/fixtures';
import type { Database, Json } from '../src/lib/database.types';
localOnly();
const sql = postgres(process.env.DATABASE_URL!, { max: 6 });
let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`PASS ${name}`);
}
function ok<T>(r: { data: T; error: unknown }): NonNullable<T> {
  assert.equal(r.error, null);
  assert.notEqual(r.data, null);
  return r.data!;
}
try {
  const anon = createClient<Database>(url, key, { auth: { persistSession: false } });
  const [applicant, r1, r2, lead, foreign, unassigned] = await Promise.all([
    login(`integration-${randomUUID()}@example.test`),
    login('reviewer1@example.test'),
    login('reviewer2@example.test'),
    login('lead@example.test'),
    login('other-lead@example.test'),
    login('reviewer8@example.test'),
  ]);
  const app = ok(await applicant.client.rpc('start_application', { p_cycle_id: CYCLE }));
  const base = draft(17);
  let version = 0;
  await test('anonymous responses contain no rubric or application data', async () => {
    assert.ok(ok(await anon.from('cycles').select('*')).length >= 2);
    const a = await anon.from('applications').select('*');
    assert.ok(a.error || !a.data?.length);
    const r = await anon.from('cycle_rubrics').select('*');
    assert.ok(r.error || !r.data?.length);
  });
  await test('draft ownership and reverse membership boundary', async () => {
    assert.equal(ok(await lead.client.from('applications').select('*').eq('id', app)).length, 0);
    await assert.rejects(
      sql`insert into public.memberships(organization_id,user_id,role,display_name) values(${ORG},${applicant.user.id},'reviewer','Blocked')`,
      /active application/,
    );
    const staffStart = await r1.client.rpc('start_application', { p_cycle_id: CYCLE });
    assert.match(staffStart.error!.message, /Staff cannot/);
    const cross = await r1.client.rpc('start_application', { p_cycle_id: OTHER_CYCLE });
    assert.equal(cross.error, null);
    const newOrgId = randomUUID();
    await sql`insert into public.organizations(id,slug,name,description,contact_email) values(${newOrgId},${'test-' + newOrgId},'Test','Test','test@example.test')`;
    const results = await Promise.allSettled([
      applicant.client.rpc('start_application', { p_cycle_id: CYCLE }),
      sql`insert into public.memberships(organization_id,user_id,role,display_name) values(${ORG},${applicant.user.id},'reviewer','Race')`,
    ]);
    assert.equal(results[1].status, 'rejected');
  });
  await test('stale tabs and invalid direct writes are rejected', async () => {
    const token = (await applicant.client.auth.getSession()).data.session!.access_token;
    const nullVersion = await fetch(`${url}/rest/v1/rpc/save_application`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_id: app, p_revision: null, p_data: base }),
    });
    assert.equal(nullVersion.ok, false);
    const saved = ok(
      await applicant.client.rpc('save_application', {
        p_id: app,
        p_revision: 0,
        p_data: base as Json,
      }),
    );
    version = saved.revision;
    assert.match(
      (
        await applicant.client.rpc('save_application', {
          p_id: app,
          p_revision: 0,
          p_data: base as Json,
        })
      ).error!.message,
      /Revision conflict/,
    );
    assert.ok(
      (await applicant.client.from('applications').update({ lifecycle: 'submitted' }).eq('id', app))
        .error,
    );
    const invalid = { ...base, preferences: ['build', 'build'] };
    assert.ok(
      (
        await applicant.client.rpc('save_application', {
          p_id: app,
          p_revision: version,
          p_data: invalid as Json,
        })
      ).error,
    );
    const oversized = { ...base, answers: { ...base.answers, motivation: 'x'.repeat(2001) } };
    assert.ok(
      (
        await applicant.client.rpc('save_application', {
          p_id: app,
          p_revision: version,
          p_data: oversized as Json,
        })
      ).error,
    );
  });
  await test('concurrent submission creates one immutable receipt and outbox event', async () => {
    const receipts = await Promise.all([
      applicant.client.rpc('submit_application', { p_id: app, p_revision: version }),
      applicant.client.rpc('submit_application', { p_id: app, p_revision: version }),
    ]);
    receipts.forEach((r) => assert.equal(r.error, null));
    assert.deepEqual(receipts[0].data, receipts[1].data);
    const [counts] =
      await sql`select (select count(*) from public.outbox_events where application_id=${app})::int as outbox,(select count(*) from public.audit_events where application_id=${app} and event='Application submitted')::int as audit`;
    assert.equal(counts.outbox, 1);
    assert.equal(counts.audit, 1);
    assert.match(
      (
        await applicant.client.rpc('save_application', {
          p_id: app,
          p_revision: version,
          p_data: base as Json,
        })
      ).error!.message,
      /locked/,
    );
    await sql`insert into public.profiles values(${applicant.user.id},'Changed') on conflict(id) do update set preferred_name='Changed'`;
    assert.equal(
      (
        ok(await applicant.client.from('applications').select('snapshot').eq('id', app).single())
          .snapshot as typeof base
      ).preferred_name,
      base.preferred_name,
    );
    await assert.rejects(
      sql`update public.applications set snapshot='{}' where id=${app}`,
      /immutable/,
    );
  });
  const a1 = randomUUID(),
    a2 = randomUUID();
  await sql`insert into public.review_assignments(id,organization_id,application_id,reviewer_id) values(${a1},${ORG},${app},${id('reviewer:1')}),(${a2},${ORG},${app},${id('reviewer:2')})`;
  const commentArgs = {
    p_application_id: app,
    p_request_id: randomUUID(),
    p_body: '<b>PRIVATE_DISCUSSION_COMMENT</b>',
  };
  const readComments = (client: typeof anon) =>
    client.from('discussion_posts').select('*').eq('application_id', app).order('id');
  await test('tenant, assignment and applicant ownership restrictions hold for known IDs', async () => {
    assert.equal(ok(await foreign.client.from('applications').select('*').eq('id', app)).length, 0);
    assert.equal(
      ok(await unassigned.client.from('applications').select('*').eq('id', app)).length,
      0,
    );
    assert.equal(
      ok(await applicant.client.from('applications').select('*').eq('id', id('application:1')))
        .length,
      0,
    );
    for (const table of [
      'reviews',
      'application_workflow',
      'review_assignments',
      'audit_events',
    ] as const)
      assert.equal(
        ok(await applicant.client.from(table).select('*').eq('application_id', app)).length,
        0,
      );
    assert.ok((await applicant.client.from('outbox_events').select('*')).error);
    assert.equal(
      ok(await lead.client.from('applications').select('*').eq('id', id('other-application')))
        .length,
      0,
    );
    assert.equal(ok(await r1.client.from('applications').select('*').eq('id', app)).length, 1);
    await assert.rejects(
      sql`insert into public.review_assignments(organization_id,application_id,reviewer_id) values(${OTHER_ORG},${app},${id('other-owner')})`,
    );
  });
  const hidden = review(2, 'do_not_advance');
  hidden.criteria.learning.note = 'PRIVATE_DRAFT_SENTINEL';
  await test('draft reviews are private to their assigned author, including from leads', async () => {
    ok(
      await r1.client.rpc('save_review', {
        p_assignment_id: a1,
        p_revision: 0,
        p_content: hidden as Json,
      }),
    );
    assert.equal(
      ok(await r2.client.from('reviews').select('*').eq('application_id', app)).length,
      0,
    );
    assert.equal(
      ok(await lead.client.from('reviews').select('*').eq('application_id', app)).length,
      0,
    );
    assert.equal(
      ok(await r1.client.from('reviews').select('*').eq('application_id', app)).length,
      1,
    );
    assert.ok(
      (
        await r2.client.rpc('save_review', {
          p_assignment_id: a1,
          p_revision: 1,
          p_content: review() as Json,
        })
      ).error,
    );
  });
  await test('draft saves leave staff activity and its entry count unchanged', async () => {
    for (const client of [lead.client, r1.client, r2.client]) {
      const events = ok(
        await client.rpc('activity_timeline', { p_org_id: ORG, p_application_id: app }),
      );
      assert.deepEqual(
        events.map(({ event }) => event),
        ['Application submitted'],
      );
    }
  });
  await test('one submitted review is visible before the second completes', async () => {
    ok(
      await r1.client.rpc('save_review', {
        p_assignment_id: a1,
        p_revision: 1,
        p_content: hidden as Json,
        p_submit: true,
      }),
    );
    assert.equal(
      ok(await lead.client.from('reviews').select('*').eq('application_id', app)).length,
      1,
    );
    assert.equal(
      ok(await r2.client.from('reviews').select('*').eq('application_id', app)).length,
      1,
    );
    assert.equal(
      ok(
        await lead.client
          .from('application_workflow')
          .select('*')
          .eq('application_id', app)
          .single(),
      ).discussion_unlocked_at,
      null,
    );
    assert.ok(
      (
        await r1.client.rpc('save_review', {
          p_assignment_id: a1,
          p_revision: 2,
          p_content: review() as Json,
        })
      ).error,
    );
    assert.ok(
      (await r1.client.from('reviews').update({ content: {} }).eq('assignment_id', a1)).error,
    );
  });
  await test('discussion is available before all required reviews are submitted', async () => {
    const [fixture] = await sql`insert into public.discussion_posts
      (application_id,organization_id,author_id,author_name,request_id,body)
      values(${app},${ORG},${lead.user.id},'Test fixture',${randomUUID()},'Pre-gate fixture')
      returning id`;
    try {
      for (const caller of [lead, r1, r2]) {
        assert.deepEqual(
          ok(await readComments(caller.client)).map((p) => String(p.id)),
          [String(fixture.id)],
        );
      }
      // This post stays as the first comment for the open-discussion test below.
      ok(await r2.client.rpc('post_discussion', commentArgs));
    } finally {
      await sql`delete from public.discussion_posts where id=${fixture.id}`;
    }
  });
  await test('completed revoked work counts and live revocation removes future access', async () => {
    await sql`update public.memberships set active=false where organization_id=${ORG} and user_id=${id('reviewer:1')}`;
    assert.equal(ok(await r1.client.from('applications').select('*').eq('id', app)).length, 0);
    assert.equal(
      ok(await r1.client.from('reviews').select('*').eq('application_id', app)).length,
      0,
    );
    assert.ok(
      (
        await r1.client.rpc('save_review', {
          p_assignment_id: a1,
          p_revision: 2,
          p_content: hidden as Json,
          p_submit: true,
        })
      ).error,
    );
    ok(
      await r2.client.rpc('save_review', {
        p_assignment_id: a2,
        p_revision: 0,
        p_content: review(3) as Json,
        p_submit: true,
      }),
    );
    const gate = ok(
      await lead.client.from('application_workflow').select('*').eq('application_id', app).single(),
    );
    assert.ok(gate.discussion_unlocked_at);
    assert.equal(gate.contributing_review_ids.length, 2);
    assert.equal(
      ok(await lead.client.from('reviews').select('*').eq('application_id', app)).length,
      2,
    );
    assert.equal(
      ok(await applicant.client.from('reviews').select('*').eq('application_id', app)).length,
      0,
    );
    await assert.rejects(
      sql`update public.application_workflow set discussion_unlocked_at=null where application_id=${app}`,
      /immutable/,
    );
    await sql`update public.memberships set active=true where organization_id=${ORG} and user_id=${id('reviewer:1')}`;
    // Membership renewal does not revive revoked assignments.
    assert.equal(ok(await r1.client.from('applications').select('*').eq('id', app)).length, 0);
  });
  await test('application activity uses live access and excludes peer progress and contents', async () => {
    const read = (client: typeof anon, orgId = ORG, page = 1) =>
      client.rpc('activity_timeline', { p_org_id: orgId, p_application_id: app, p_page: page });
    const manager = ok(await read(lead.client));
    assert.deepEqual(manager.map((event) => event.event).sort(), [
      'Application submitted',
      'Independent review submitted',
      'Independent review submitted',
      'Screening assignment automatically revoked',
      'Screening completed',
    ]);
    const submission = manager.find(({ event }) => event === 'Application submitted')!;
    assert.equal(submission.actor, 'Applicant');
    assert.equal(submission.entity_id, app);
    assert.ok(submission.entity_version > 0);
    assert.ok(Number.isFinite(Date.parse(submission.occurred_at)));
    assert.match(submission.reference, /^[a-f0-9-]{36}$/);
    const reviewer = ok(await read(r2.client));
    assert.deepEqual(
      reviewer.map(({ event }) => event),
      ['Independent review submitted', 'Application submitted'],
    );
    assert.deepEqual(ok(await read(r2.client, ORG, 2)), []);
    for (const client of [r1.client, applicant.client, unassigned.client, foreign.client]) {
      assert.deepEqual(ok(await read(client)), []);
    }
    assert.deepEqual(ok(await read(lead.client, OTHER_ORG)), []);
    assert.ok((await read(anon)).error);
    assert.deepEqual(
      ok(await r2.client.from('audit_events').select('id').eq('application_id', app)),
      [],
    );
    for (const events of [manager, reviewer]) {
      for (const entry of events) {
        assert.deepEqual(Object.keys(entry).sort(), [
          'actor',
          'entity_id',
          'entity_name',
          'entity_type',
          'entity_version',
          'event',
          'occurred_at',
          'reference',
        ]);
      }
      assert.ok(!JSON.stringify(events).includes('PRIVATE_DRAFT_SENTINEL'));
    }
  });
  await test('open discussion is append-only, idempotent and subject to live access', async () => {
    const results = await Promise.all([
      r2.client.rpc('post_discussion', commentArgs),
      r2.client.rpc('post_discussion', commentArgs),
    ]);
    const first = ok(results[0]);
    assert.equal(ok(results[1]), first);
    const author = ok(
      await lead.client
        .from('memberships')
        .select('display_name')
        .eq('organization_id', ORG)
        .eq('user_id', r2.user.id)
        .single(),
    );
    const [saved] = ok(await readComments(lead.client));
    assert.equal(saved.id, first);
    assert.equal(saved.author_id, r2.user.id);
    assert.equal(saved.author_name, author.display_name);
    assert.equal(saved.body, commentArgs.p_body);
    const gate = ok(
      await lead.client
        .from('application_workflow')
        .select('discussion_unlocked_at')
        .eq('application_id', app)
        .single(),
    );
    assert.ok(gate.discussion_unlocked_at);
    assert.equal(ok(await readComments(r2.client)).length, 1);
    for (const body of [' \t\n', '🚀'.repeat(2001), 'Different text with the same request ID']) {
      assert.match(
        (await r2.client.rpc('post_discussion', { ...commentArgs, p_body: body })).error!.message,
        /Invalid comment/,
      );
    }
    const second = ok(
      await lead.client.rpc('post_discussion', {
        ...commentArgs,
        p_body: '🚀'.repeat(2000),
      }),
    );
    // Another author can use the same request ID independently.
    assert.notEqual(second, first);
    assert.ok((await anon.rpc('post_discussion', commentArgs)).error);
    const anonymousRead = await readComments(anon);
    assert.ok(anonymousRead.error || !anonymousRead.data?.length);
    for (const caller of [applicant, unassigned, r1, foreign]) {
      assert.deepEqual(ok(await readComments(caller.client)), []);
      const denied = await caller.client.rpc('post_discussion', commentArgs);
      assert.equal(denied.data, null);
      assert.match(denied.error!.message, /Discussion unavailable/);
    }
    assert.ok(
      (
        await lead.client.from('discussion_posts').insert({
          application_id: app,
          organization_id: ORG,
          author_id: lead.user.id,
          author_name: 'Spoofed author',
          request_id: randomUUID(),
          body: 'Direct insert',
        })
      ).error,
    );
    assert.ok(
      (await r2.client.from('discussion_posts').update({ body: 'Edited' }).eq('id', first)).error,
    );
    assert.ok((await lead.client.from('discussion_posts').delete().eq('id', first)).error);

    await sql`update public.review_assignments set state='revoked' where id=${a2}`;
    assert.deepEqual(ok(await readComments(r2.client)), []);
    for (const requestId of [commentArgs.p_request_id, randomUUID()]) {
      const denied = await r2.client.rpc('post_discussion', {
        ...commentArgs,
        p_request_id: requestId,
      });
      assert.equal(denied.data, null);
      assert.match(denied.error!.message, /Discussion unavailable/);
    }
    assert.deepEqual(
      ok(await readComments(lead.client)).map((p) => p.id),
      [first, second],
    );
    assert.equal(
      ok(await lead.client.from('reviews').select('id').eq('application_id', app)).length,
      2,
    );
  });
  await test('concurrent final reviews serialize into one frozen completion record', async () => {
    const u = await login(`race-${randomUUID()}@example.test`);
    const x = ok(await u.client.rpc('start_application', { p_cycle_id: CYCLE }));
    ok(await u.client.rpc('save_application', { p_id: x, p_revision: 0, p_data: base as Json }));
    ok(await u.client.rpc('submit_application', { p_id: x, p_revision: 1 }));
    const s1 = randomUUID(),
      s2 = randomUUID();
    await sql`insert into public.review_assignments(id,organization_id,application_id,reviewer_id) values(${s1},${ORG},${x},${id('reviewer:1')}),(${s2},${ORG},${x},${id('reviewer:2')})`;
    const results = await Promise.all([
      r1.client.rpc('save_review', {
        p_assignment_id: s1,
        p_revision: 0,
        p_content: review() as Json,
        p_submit: true,
      }),
      r2.client.rpc('save_review', {
        p_assignment_id: s2,
        p_revision: 0,
        p_content: review(2) as Json,
        p_submit: true,
      }),
    ]);
    results.forEach((r) => assert.equal(r.error, null));
    const gate = ok(
      await lead.client.from('application_workflow').select('*').eq('application_id', x).single(),
    );
    assert.ok(gate.discussion_unlocked_at);
    assert.equal(new Set(gate.contributing_review_ids).size, 2);
    await assert.rejects(
      sql`insert into public.review_assignments(organization_id,application_id,reviewer_id) values(${ORG},${x},${id('reviewer:3')})`,
      /frozen/,
    );
    assert.equal((await u.client.rpc('withdraw_application', { p_id: x })).error, null);
    assert.equal(ok(await r2.client.from('applications').select('*').eq('id', x)).length, 0);
    await sql`insert into public.memberships(organization_id,user_id,role,display_name) values(${ORG},${u.user.id},'lead','Former applicant')`;
    assert.equal(ok(await u.client.from('reviews').select('*').eq('application_id', x)).length, 0);
    assert.equal(
      ok(await u.client.from('application_workflow').select('*').eq('application_id', x)).length,
      0,
    );
  });
  await test('unfinished revocation needs replacement and recusal keeps the requirement', async () => {
    const u = await login(`replacement-${randomUUID()}@example.test`);
    const x = ok(await u.client.rpc('start_application', { p_cycle_id: CYCLE }));
    ok(await u.client.rpc('save_application', { p_id: x, p_revision: 0, p_data: base as Json }));
    ok(await u.client.rpc('submit_application', { p_id: x, p_revision: 1 }));
    const s1 = randomUUID(),
      s2 = randomUUID(),
      s3 = randomUUID();
    await sql`insert into public.review_assignments(id,organization_id,application_id,reviewer_id) values(${s1},${ORG},${x},${id('reviewer:1')}),(${s2},${ORG},${x},${id('reviewer:2')})`;
    ok(
      await r1.client.rpc('save_review', {
        p_assignment_id: s1,
        p_revision: 0,
        p_content: review() as Json,
        p_submit: true,
      }),
    );
    await sql`update public.review_assignments set state='recused' where id=${s2}`;
    assert.ok(
      (
        await r2.client.rpc('save_review', {
          p_assignment_id: s2,
          p_revision: 0,
          p_content: review() as Json,
          p_submit: true,
        })
      ).error,
    );
    assert.equal(
      ok(
        await lead.client.from('application_workflow').select('*').eq('application_id', x).single(),
      ).discussion_unlocked_at,
      null,
    );
    await sql`insert into public.review_assignments(id,organization_id,application_id,reviewer_id) values(${s3},${ORG},${x},${id('reviewer:8')})`;
    ok(
      await unassigned.client.rpc('save_review', {
        p_assignment_id: s3,
        p_revision: 0,
        p_content: review() as Json,
        p_submit: true,
      }),
    );
    assert.ok(
      ok(
        await lead.client.from('application_workflow').select('*').eq('application_id', x).single(),
      ).discussion_unlocked_at,
    );
    await assert.rejects(
      sql`insert into public.review_assignments(organization_id,application_id,reviewer_id) values(${ORG},${x},${id('reviewer:8')})`,
    );
  });
  await test('database time rejects late submissions; published form and rubric stay frozen', async () => {
    const c = randomUUID();
    await sql`insert into public.cycles(id,organization_id,slug,title,state,deadline,eligibility,subteams,form_definition) values(${c},${ORG},${'closed-' + c},'Deadline test','open',now()+interval '1 hour','Test',${sql.json(subteams)},${sql.json(questions)})`;
    const x = ok(await applicant.client.rpc('start_application', { p_cycle_id: c }));
    ok(
      await applicant.client.rpc('save_application', {
        p_id: x,
        p_revision: 0,
        p_data: base as Json,
      }),
    );
    await sql`update public.cycles set state='closed' where id=${c}`;
    assert.ok((await applicant.client.rpc('submit_application', { p_id: x, p_revision: 1 })).error);
    await assert.rejects(
      sql`update public.cycles set form_definition='[]' where id=${CYCLE}`,
      /frozen/,
    );
    await assert.rejects(
      sql`update public.cycle_rubrics set definition='[]' where cycle_id=${CYCLE}`,
      /frozen/,
    );
    const expired = randomUUID();
    await sql`insert into public.cycles(id,organization_id,slug,title,state,deadline,eligibility,subteams,form_definition) values(${expired},${ORG},${'expired-' + expired},'Expired test','open',now()-interval '1 minute','Test',${sql.json(subteams)},${sql.json(questions)})`;
    const expiredApp = randomUUID();
    await sql`insert into public.applications(id,organization_id,cycle_id,applicant_id,draft) values(${expiredApp},${ORG},${expired},${applicant.user.id},${sql.json(base)})`;
    assert.match(
      (await applicant.client.rpc('submit_application', { p_id: expiredApp, p_revision: 0 })).error!
        .message,
      /deadline/,
    );
  });
  await testApplicationResumes(
    sql,
    lead.client,
    r1,
    foreign.client,
    unassigned.client,
    await login(`resume-other-${randomUUID()}@example.test`),
  );
  await testCycleManagement(lead, foreign, unassigned, applicant);
  await testCodingQuestions(sql, lead, r1, r2, applicant, unassigned, foreign);
  await testInterviews(sql, lead, r1, r2, unassigned, foreign, applicant);
  await testStaffManagement(sql, lead, r2, foreign);
  await testStaffInvitations(sql, lead.client, r2.client, foreign.client);
  await testStaffQueue(sql, lead.client, r1.client, foreign.client, applicant.client);
  await testScreeningAssignments(sql, lead, r1, r2, foreign, unassigned, applicant);
  await testDecisions(sql, lead, r1, foreign);
  await testDecisionEmails(sql, lead, r1, unassigned, foreign, applicant);
  await testNotificationOutbox(sql, lead, r2, foreign);
  await testRetention(sql, lead);
  await testRateLimits(sql);
  console.log(
    `Verified ${passed} core workflow and discussion scenarios, 5 cycle management groups, 3 staff management groups, 3 invitation groups, staff queue pagination, and screening assignment preview and commit against real local OTP sessions and PostgreSQL.`,
  );
} finally {
  await sql.end();
}
