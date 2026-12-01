import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { createClient } from '@supabase/supabase-js';
import { CYCLE, ORG, applicantName, id, review, rubric } from '../scripts/fixtures';
import type { StaffQueue } from '../src/modules/reviews/service';
import type { Database } from '../src/lib/database.types';
import { key, login, url } from './auth';

type Session = Awaited<ReturnType<typeof login>>;
type PreviewRow = {
  application_id: string;
  revision: number | null;
  published_version: number;
  published_draft_revision: number | null;
  outcome: string | null;
  accepted_subteam: string | null;
  applicant_message: string | null;
  errors: string[];
};
function ok<T>(result: { data: T; error: unknown }): NonNullable<T> {
  assert.equal(result.error, null, JSON.stringify(result.error));
  assert.notEqual(result.data, null);
  return result.data!;
}

export async function testDecisions(
  sql: ReturnType<typeof postgres>,
  owner: Session,
  reviewer: Session,
  foreign: Session,
) {
  const [applicant, lead] = await Promise.all([
    login('applicant9@example.test'),
    login(`decisions-lead-${randomUUID()}@example.test`),
  ]);
  await sql`insert into public.memberships(organization_id,user_id,role,display_name)
    values(${ORG},${lead.user.id},'lead','Decisions lead')`;
  const accepted = id('application:9');
  const interviewed = id('application:10');
  const missingMessage = id('application:12');
  const missingDraft = id('application:13');
  const unscreened = id('application:85');
  const rationale = 'LEAD_ONLY_DECISION_RATIONALE';
  const message = 'Thanks for your application.\n\nWe are excited to welcome you.';
  const anon = createClient<Database>(url, key, { auth: { persistSession: false } });
  const read = (client: Session['client']) =>
    client.from('draft_decisions').select('*').eq('application_id', accepted);
  const save = (
    actor: Session,
    app: string,
    revision: number,
    outcome: string,
    applicantMessage = message,
    subteam?: string,
  ) =>
    actor.client.rpc('save_draft_decision', {
      p_application_id: app,
      p_revision: revision,
      p_outcome: outcome,
      p_internal_rationale: rationale,
      p_applicant_message: applicantMessage,
      p_accepted_subteam: subteam,
    });
  const waive = (actor: Session, app: string) =>
    actor.client.rpc('waive_interview', { p_application_id: app });
  const preview = (client: Session['client'], outcome?: string, subteam?: string) =>
    client.rpc('preview_draft_decisions', {
      p_cycle_id: CYCLE,
      p_outcome: outcome,
      p_accepted_subteam: subteam,
    });
  const rows = async (outcome?: string, subteam?: string) =>
    ok(await preview(lead.client, outcome, subteam)) as PreviewRow[];

  const receipt = ok(
    await applicant.client.from('applications').select('snapshot').eq('id', accepted).single(),
  );
  assert.match((await waive(owner, unscreened)).error?.message ?? '', /required screening/);
  assert.ok((await waive(reviewer, accepted)).error);
  assert.ok((await waive(applicant, accepted)).error);
  assert.equal((await waive(lead, accepted)).error, null);
  assert.equal((await waive(owner, accepted)).error, null);
  assert.equal((await waive(owner, missingDraft)).error, null);
  assert.ok(
    (
      await owner.client.rpc('assign_interview', {
        p_application_id: accepted,
        p_interviewer_id: reviewer.user.id,
        p_rubric: rubric,
      })
    ).error,
  );

  assert.ok((await save(lead, accepted, 0, 'invalid')).error);
  assert.ok((await save(lead, accepted, 0, 'accepted', message, 'unknown')).error);
  assert.ok((await save(lead, accepted, 0, 'waitlisted', message, 'build')).error);
  assert.ok((await save(lead, accepted, 0, 'accepted', 'x'.repeat(5001))).error);
  assert.equal(ok(await save(lead, accepted, 0, 'accepted', message, 'build')).revision, 1);
  const concurrent = await Promise.all([
    save(lead, accepted, 1, 'accepted', message, 'build'),
    save(owner, accepted, 1, 'accepted', message, 'build'),
  ]);
  assert.equal(concurrent.filter((result) => !result.error).length, 1);
  assert.match(
    concurrent.find((result) => result.error)?.error?.message ?? '',
    /Revision conflict/,
  );
  assert.equal(ok(await read(owner.client))[0].internal_rationale, rationale);
  assert.ok(
    (
      await owner.client
        .from('draft_decisions')
        .update({ outcome: 'rejected' })
        .eq('application_id', accepted)
    ).error,
  );
  for (const actor of [applicant, reviewer, foreign]) {
    assert.deepEqual(ok(await read(actor.client)), []);
    assert.ok((await save(actor, accepted, 2, 'rejected')).error);
    assert.ok((await preview(actor.client)).error);
  }
  assert.ok((await read(anon)).error);
  assert.ok((await preview(anon)).error);

  ok(await save(owner, unscreened, 0, 'rejected'));
  ok(await save(owner, missingMessage, 0, 'rejected', ' \n\t '));
  assert.equal((await waive(owner, missingMessage)).error, null);
  const firstInterview = ok(
    await owner.client.rpc('assign_interview', {
      p_application_id: interviewed,
      p_interviewer_id: reviewer.user.id,
      p_rubric: rubric,
    }),
  );
  ok(await save(lead, interviewed, 0, 'waitlisted'));
  assert.match((await waive(lead, interviewed)).error?.message ?? '', /cannot be waived/);
  ok(
    await reviewer.client.rpc('close_interview', {
      p_assignment_id: firstInterview,
      p_state: 'recused',
    }),
  );
  assert.match((await waive(lead, interviewed)).error?.message ?? '', /cannot be waived/);
  const mixed = new Map((await rows()).map((row) => [row.application_id, row]));
  assert.deepEqual(
    [...mixed.values()]
      .filter((row) => !row.errors.length && row.revision !== row.published_draft_revision)
      .map((row) => row.application_id),
    [accepted],
  );
  assert.ok(mixed.get(unscreened)?.errors.includes('Required screening reviews are incomplete.'));
  assert.ok(
    mixed.get(interviewed)?.errors.includes('Required interview evaluation is incomplete.'),
  );
  assert.deepEqual(mixed.get(missingDraft)?.errors, ['Draft decision is missing.']);
  assert.deepEqual(mixed.get(missingMessage)?.errors, ['Applicant message is missing.']);
  assert.deepEqual(
    (await rows('accepted', 'build')).map((row) => row.application_id),
    [accepted],
  );
  assert.deepEqual(await rows('accepted', 'design'), []);
  assert.equal(mixed.get(accepted)?.applicant_message, message);
  assert.equal(mixed.get(accepted)?.revision, 2);
  assert.ok(!JSON.stringify([...mixed.values()]).includes(rationale));

  const replacement = ok(
    await owner.client.rpc('assign_interview', {
      p_application_id: interviewed,
      p_interviewer_id: lead.user.id,
    }),
  );
  ok(
    await lead.client.rpc('save_interview', {
      p_assignment_id: replacement,
      p_revision: 0,
      p_content: review(),
      p_submit: true,
    }),
  );
  assert.equal(
    (await lead.client.rpc('complete_interview', { p_application_id: interviewed })).error,
    null,
  );
  assert.deepEqual(
    (await rows('waitlisted')).find((row) => row.application_id === interviewed)?.errors,
    [],
  );
  assert.deepEqual(ok(await preview(owner.client)), await rows());

  assert.equal(
    (await applicant.client.rpc('withdraw_application', { p_id: accepted })).error,
    null,
  );
  assert.ok((await save(owner, accepted, 2, 'rejected')).error);
  const withdrawn = (await rows('accepted'))[0];
  assert.deepEqual(withdrawn.errors, ['Application withdrawn.']);
  assert.equal(withdrawn.applicant_message, null);
  assert.deepEqual(
    ok(await applicant.client.from('applications').select('snapshot').eq('id', accepted).single()),
    receipt,
  );
  await testPublication(sql, owner, lead, reviewer, foreign);
  await sql`update public.memberships set active=false where organization_id=${ORG} and user_id=${lead.user.id}`;
  assert.ok((await preview(lead.client)).error);
  assert.match(
    (
      await lead.client.rpc('publish_decisions', {
        p_cycle_id: CYCLE,
        p_selection: [{ application_id: id('application:58'), revision: 2, published_version: 1 }],
      })
    ).error?.message ?? '',
    /publication unavailable/,
  );
  assert.deepEqual(
    ok(await lead.client.from('draft_decisions').select('*').eq('application_id', interviewed)),
    [],
  );
  console.log(
    'PASS private decision drafts, concurrent revisions, both readiness paths and exact filtered preview',
  );
}

async function testPublication(
  sql: ReturnType<typeof postgres>,
  owner: Session,
  lead: Session,
  reviewer: Session,
  foreign: Session,
) {
  const [applicant, withdrawing, waitlisted] = await Promise.all(
    [56, 57, 58].map((n) => login(`applicant${n}@example.test`)),
  );
  const accepted = id('application:56');
  const withdrawn = id('application:57');
  const promotion = id('application:58');
  const rejected = id('application:59');
  const emailMessage = 'Thank you for applying.\n\nHere is your result.';
  const save = (applicationId: string, revision: number, outcome: string, message = emailMessage) =>
    lead.client.rpc('save_draft_decision', {
      p_application_id: applicationId,
      p_revision: revision,
      p_outcome: outcome,
      p_internal_rationale: 'PRIVATE_PUBLICATION_RATIONALE',
      p_applicant_message: message,
      p_accepted_subteam: outcome === 'accepted' ? 'build' : undefined,
    });
  const preview = async (...ids: string[]) =>
    (
      ok(
        await lead.client.rpc('preview_draft_decisions', {
          p_cycle_id: CYCLE,
          p_application_ids: ids,
        }),
      ) as PreviewRow[]
    ).map(({ application_id, revision, published_version, errors }) => {
      assert.deepEqual(errors, []);
      return { application_id, revision, published_version };
    });
  const publish = (actor: Session, selection: Awaited<ReturnType<typeof preview>>) =>
    actor.client.rpc('publish_decisions', { p_cycle_id: CYCLE, p_selection: selection });
  const result = async (actor: Session, applicationId?: string) =>
    ok(await actor.client.rpc('own_published_decisions', { p_application_id: applicationId }));
  const promotionQueue = async (view: string) =>
    ok(
      await lead.client.rpc('staff_queue', {
        p_org_id: ORG,
        p_cycle_id: CYCLE,
        p_filters: { view, q: applicantName(58) },
      }),
    ) as StaffQueue;

  for (const app of [accepted, withdrawn, rejected]) {
    assert.equal((await lead.client.rpc('waive_interview', { p_application_id: app })).error, null);
    ok(await save(app, 0, app === accepted ? 'accepted' : 'rejected'));
  }
  const attempted = await preview(accepted, withdrawn);
  assert.deepEqual(await result(applicant), []);
  assert.deepEqual(await result(withdrawing), []);
  const anon = createClient<Database>(url, key, { auth: { persistSession: false } });
  assert.ok((await anon.rpc('own_published_decisions')).error);
  assert.ok(
    (await anon.rpc('publish_decisions', { p_cycle_id: CYCLE, p_selection: attempted })).error,
  );
  for (const actor of [applicant, reviewer, foreign]) {
    assert.ok((await publish(actor, attempted)).error);
  }
  assert.ok((await publish(lead, [])).error);
  assert.ok((await publish(lead, [attempted[0], attempted[0]])).error);
  const unready = { application_id: id('application:85'), revision: 1, published_version: 0 };
  assert.match(
    (await publish(lead, [...attempted, unready])).error?.message ?? '',
    /Revision conflict/,
  );

  const updatedMessage = 'Your spot is confirmed.\n\nSee you at kickoff.';
  ok(await save(accepted, 1, 'accepted', updatedMessage));
  assert.match((await publish(lead, attempted)).error?.message ?? '', /Revision conflict/);
  assert.deepEqual(await result(withdrawing), []);

  const beforeWithdrawal = await preview(accepted, withdrawn);
  const snapshot = () =>
    withdrawing.client.from('applications').select('snapshot').eq('id', withdrawn).single();
  const receipt = ok(await snapshot());
  assert.equal(
    (await withdrawing.client.rpc('withdraw_application', { p_id: withdrawn })).error,
    null,
  );
  assert.match((await publish(lead, beforeWithdrawal)).error?.message ?? '', /Revision conflict/);
  assert.deepEqual(await result(applicant), []);
  assert.deepEqual(await result(withdrawing), []);
  assert.deepEqual(ok(await snapshot()), receipt);

  const batch = await preview(accepted, rejected);
  const published = await Promise.all([publish(lead, batch), publish(owner, [...batch].reverse())]);
  assert.deepEqual(published.map(ok), [2, 2]);
  assert.equal(ok(await publish(lead, batch)), 2);
  assert.deepEqual(await result(applicant), [
    {
      application_id: accepted,
      outcome: 'accepted',
      accepted_subteam: 'build',
      applicant_message: updatedMessage,
    },
  ]);
  for (const actor of [withdrawing, waitlisted, reviewer, foreign, lead]) {
    assert.deepEqual(await result(actor, accepted), []);
  }
  assert.deepEqual(await result(applicant, rejected), []);
  for (const actor of [applicant, lead]) {
    assert.ok((await actor.client.from('published_decisions').select('*')).error);
    assert.ok((await actor.client.from('outbox_events').select('*')).error);
    assert.ok(
      (
        await actor.client
          .from('published_decisions')
          .update({ outcome: 'waitlisted' })
          .eq('application_id', accepted)
      ).error,
    );
  }

  const earlier = await result(waitlisted);
  assert.equal(earlier[0].outcome, 'waitlisted');
  assert.equal((await promotionQueue('pending')).filtered, 0);
  assert.equal((await promotionQueue('published')).rows[0]?.decisionStatus, 'published');
  ok(await save(promotion, 1, 'accepted', 'A spot opened on Build.'));
  assert.equal((await promotionQueue('pending')).rows[0]?.decisionStatus, 'ready_to_publish');
  assert.equal((await promotionQueue('published')).filtered, 0);
  const correction = await preview(promotion);
  assert.equal(correction[0].published_version, 1);
  const previousAcceptance = batch.find((item) => item.application_id === accepted)!;
  assert.match(
    (await publish(lead, [...correction, previousAcceptance])).error?.message ?? '',
    /Revision conflict/,
  );
  assert.deepEqual(await result(waitlisted), earlier);
  assert.equal(ok(await publish(lead, correction)), 1);
  assert.equal((await promotionQueue('published')).rows[0]?.decisionStatus, 'published');
  assert.equal(
    ok(await publish(lead, [{ application_id: promotion, revision: 1, published_version: 0 }])),
    1,
  );
  assert.deepEqual(await result(waitlisted), [
    {
      application_id: promotion,
      outcome: 'accepted',
      accepted_subteam: 'build',
      applicant_message: 'A spot opened on Build.',
    },
  ]);

  const history = await sql`
    select p.version, p.draft_revision, p.outcome, p.applicant_message, e.deduplication_key
    from public.published_decisions p
    join public.outbox_events e on e.application_id = p.application_id and e.decision_version = p.version
    where p.application_id = ${promotion} order by p.version`;
  assert.deepEqual(
    [...history],
    [
      {
        version: 1,
        draft_revision: 1,
        outcome: 'waitlisted',
        applicant_message: earlier[0].applicant_message,
        deduplication_key: `decision:${promotion}:1`,
      },
      {
        version: 2,
        draft_revision: 2,
        outcome: 'accepted',
        applicant_message: 'A spot opened on Build.',
        deduplication_key: `decision:${promotion}:2`,
      },
    ],
  );
  const counts = await sql`select
    (select count(*)::int from public.published_decisions where application_id in (${accepted},${rejected},${withdrawn})) as publications,
    (select count(*)::int from public.outbox_events where kind='decision_published' and application_id in (${accepted},${rejected},${withdrawn})) as intents`;
  assert.deepEqual(counts[0], { publications: 2, intents: 2 });
  const audit = await sql`select actor_id, details from public.audit_events
    where application_id = ${promotion} and event = 'Decision published' order by id`;
  assert.deepEqual(
    [...audit],
    [
      { actor_id: owner.user.id, details: { version: 1, draft_revision: 1 } },
      { actor_id: lead.user.id, details: { version: 2, draft_revision: 2 } },
    ],
  );
  const timeline = ok(
    await lead.client.rpc('activity_timeline', {
      p_org_id: ORG,
      p_application_id: promotion,
    }),
  );
  const publicationEvents = timeline.filter(({ event }) => event === 'Decision published');
  assert.deepEqual(
    publicationEvents.map(({ entity_version }) => entity_version),
    [2, 1],
  );
  assert.ok(publicationEvents.every(({ entity_id }) => entity_id === promotion));
  assert.ok(!JSON.stringify(timeline).includes('A spot opened on Build.'));
  console.log(
    'PASS atomic publication, stale and withdrawn selections, recipient isolation, deduplicated intents and waitlist promotion',
  );
}
