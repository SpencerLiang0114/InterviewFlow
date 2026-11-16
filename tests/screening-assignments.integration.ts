import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { createClient } from '@supabase/supabase-js';
import { key, url, type login } from './auth';
import { CYCLE, draft, id, review } from '../scripts/fixtures';
import type { Database } from '../src/lib/database.types';
import {
  balanceScreeningAssignments,
  type ScreeningChoice,
  type ScreeningSnapshot,
} from '../src/lib/screening-assignments';

type Session = Awaited<ReturnType<typeof login>>;

function ok<T>(result: { data: T; error: unknown }): NonNullable<T> {
  assert.equal(result.error, null, JSON.stringify(result.error));
  assert.notEqual(result.data, null);
  return result.data!;
}

export async function testScreeningAssignments(
  sql: ReturnType<typeof postgres>,
  lead: Session,
  first: Session,
  second: Session,
  owner: Session,
  outsider: Session,
  applicant: Session,
) {
  const org = randomUUID();
  const cycle = randomUUID();
  await sql`insert into public.organizations(id,slug,name,description,contact_email)
    values(${org},${org},'Assignment tests','Test','test@example.test')`;
  await sql`insert into public.memberships(organization_id,user_id,role,display_name) values
    (${org},${lead.user.id},'lead','Lead'),
    (${org},${first.user.id},'reviewer','Busy Reviewer'),
    (${org},${second.user.id},'reviewer','Second Reviewer'),
    (${org},${owner.user.id},'owner','Owner')`;
  await sql`insert into public.cycles(id,organization_id,slug,title,state,deadline,eligibility,subteams,form_definition)
    select ${cycle}, ${org}, 'test', 'Assignment cycle', 'open', now()+interval '1 day',
      eligibility, subteams, form_definition from public.cycles where id=${CYCLE}`;
  await sql`insert into public.cycle_rubrics(cycle_id,definition)
    select ${cycle}, definition from public.cycle_rubrics where cycle_id=${CYCLE}`;

  const names = [
    'partial',
    'empty',
    'work1',
    'work2',
    'frozen',
    'completed',
    'blocked',
    'recusal',
    'recuseRace',
    'revokeRace',
    'membershipRace',
  ] as const;
  const apps = Object.fromEntries(names.map((name) => [name, randomUUID()])) as Record<
    (typeof names)[number],
    string
  >;
  for (const [index, name] of names.entries()) {
    await sql`insert into public.applications(id,organization_id,cycle_id,applicant_id,lifecycle,snapshot,submitted_at)
      values(${apps[name]},${org},${cycle},${id(`applicant:${index + 1}`)},'submitted',
        ${sql.json({ ...draft(index + 1), preferred_name: name })}, now()+${index}*interval '1 second')`;
    await sql`insert into public.application_workflow(application_id,organization_id) values(${apps[name]},${org})`;
  }
  const withdrawing = ok(await applicant.client.rpc('start_application', { p_cycle_id: cycle }));
  ok(
    await applicant.client.rpc('save_application', {
      p_id: withdrawing,
      p_revision: 0,
      p_data: draft(),
    }),
  );
  ok(await applicant.client.rpc('submit_application', { p_id: withdrawing, p_revision: 1 }));

  async function seedAssignment(app: string, session: Session, state = 'active') {
    const [row] = await sql<{ id: string }[]>`insert into public.review_assignments
      (organization_id,application_id,reviewer_id,state) values(${org},${app},${session.user.id},${state})
      returning id`;
    return row.id;
  }
  async function complete(app: string, session: Session) {
    const assignment = await seedAssignment(app, session);
    const saved = ok(
      await session.client.rpc('save_review', {
        p_assignment_id: assignment,
        p_revision: 0,
        p_content: review(),
        p_submit: true,
      }),
    );
    return { assignment, saved };
  }
  const preserved = await seedAssignment(apps.partial, first);
  await seedAssignment(apps.work1, first);
  await seedAssignment(apps.work2, first);
  await complete(apps.frozen, first);
  await complete(apps.frozen, second);
  const contribution = await complete(apps.completed, second);
  await seedAssignment(apps.completed, first, 'recused');
  await seedAssignment(apps.completed, owner, 'recused');
  for (const session of [first, owner, lead])
    await seedAssignment(apps.blocked, session, 'recused');

  const scope = (applicationIds: string[]) => ({
    p_org_id: org,
    p_cycle_id: cycle,
    p_application_ids: applicationIds,
  });
  const preview = async (applicationIds: string[]) =>
    ok(
      await lead.client.rpc('preview_screening_assignments', scope(applicationIds)),
    ) as unknown as ScreeningSnapshot;
  const commit = (
    applicationIds: string[],
    { version }: ScreeningSnapshot,
    assignments: ScreeningChoice[],
  ) =>
    lead.client.rpc('commit_screening_assignments', {
      ...scope(applicationIds),
      p_version: version,
      p_assignments: assignments,
    });
  const choice = (applicationId: string, reviewerId: string) => ({
    application_id: applicationId,
    reviewer_id: reviewerId,
  });
  const close = (session: Session, assignment: string, state: string) =>
    session.client.rpc('close_screening_assignment', {
      p_assignment_id: assignment,
      p_state: state,
    });
  const selected = [apps.empty, apps.partial, apps.frozen];
  const initial = await preview(selected);
  const plan = balanceScreeningAssignments(initial);
  assert.deepEqual(initial, await preview([...selected].reverse()));
  assert.equal(initial.reviewers.find(({ id }) => id === first.user.id)?.pending, 3);
  assert.deepEqual(
    initial.applications.map(({ id, missing }) => [id, missing]),
    [
      [apps.partial, 1],
      [apps.empty, 2],
    ],
  );
  assert.deepEqual(
    new Set(Object.values(plan).flat()),
    new Set([lead.user.id, owner.user.id, second.user.id]),
  );
  assert.ok(!initial.applications[0].candidates.includes(first.user.id));
  assert.deepEqual((await preview([id('application:1')])).applications, []);
  const changes = Object.entries(plan).flatMap(([app, slots]) =>
    slots.map((reviewer) => choice(app, reviewer)),
  );

  const anon = createClient<Database>(url, key, { auth: { persistSession: false } });
  for (const client of [anon, first.client, applicant.client, outsider.client]) {
    assert.ok((await client.rpc('preview_screening_assignments', scope(selected))).error);
    assert.ok(
      (
        await client.rpc('commit_screening_assignments', {
          ...scope(selected),
          p_version: initial.version,
          p_assignments: changes,
        })
      ).error,
    );
  }
  for (const invalid of [
    [...changes, changes[0]],
    [
      ...changes,
      choice(
        apps.partial,
        initial.applications[0].candidates.find((id) => id !== plan[apps.partial][0])!,
      ),
    ],
    [choice(apps.partial, first.user.id)],
    [choice(apps.empty, id('applicant:2'))],
    [choice(apps.frozen, lead.user.id)],
    [choice(apps.completed, lead.user.id)],
  ]) {
    assert.match(
      (await commit(selected, initial, invalid)).error!.message,
      /Invalid screening assignments/,
    );
  }
  assert.match((await commit([apps.empty], initial, changes)).error!.message, /Revision conflict/);

  const attempts = await Promise.all([
    commit(selected, initial, changes),
    commit(selected, initial, changes),
  ]);
  assert.deepEqual(
    attempts.filter((result) => !result.error).map((result) => result.data),
    [3],
  );
  assert.match(
    attempts.find((result) => result.error)!.error!.message,
    /Revision conflict.*Refresh the preview/,
  );
  assert.match((await commit(selected, initial, changes)).error!.message, /Revision conflict/);
  assert.equal((await preview(selected)).applications.length, 0);
  const assigned = ok(
    await lead.client
      .from('review_assignments')
      .select('id,application_id,reviewer_id,state')
      .in('application_id', [apps.partial, apps.empty]),
  );
  assert.equal(assigned.length, 4);
  assert.ok(assigned.some(({ id, state }) => id === preserved && state === 'active'));
  const audit = ok(
    await lead.client
      .from('audit_events')
      .select('actor_id,application_id,details')
      .eq('organization_id', org)
      .eq('event', 'Screening reviewer assigned'),
  );
  assert.equal(audit.length, 3);
  for (const change of changes) {
    const assignment = assigned.find(
      (row) =>
        row.application_id === change.application_id && row.reviewer_id === change.reviewer_id,
    )!;
    const event = audit.find(
      (row) =>
        row.application_id === change.application_id &&
        row.details &&
        typeof row.details === 'object' &&
        'assignment_id' in row.details &&
        row.details.assignment_id === assignment.id,
    );
    assert.equal(event?.actor_id, lead.user.id);
    assert.deepEqual(event.details, {
      cycle_id: cycle,
      reviewer_id: change.reviewer_id,
      assignment_id: assignment.id,
    });
  }
  console.log(
    'PASS balanced screening preview, authorization, validation, concurrent commit, retry, and audit',
  );

  const revocationScope = [apps.blocked, apps.completed];
  const beforeRevocation = await preview(revocationScope);
  assert.deepEqual(
    beforeRevocation.applications.find(({ id }) => id === apps.blocked)?.candidates,
    [second.user.id],
  );
  ok(
    await lead.client.rpc('manage_membership', {
      p_organization_id: org,
      p_user_id: second.user.id,
      p_role: 'reviewer',
      p_active: false,
      p_revision: 0,
    }),
  );
  assert.match(
    (await commit(revocationScope, beforeRevocation, [choice(apps.blocked, second.user.id)])).error!
      .message,
    /Revision conflict/,
  );
  const afterRevocation = await preview(revocationScope);
  const remaining = balanceScreeningAssignments(afterRevocation);
  assert.deepEqual(remaining[apps.blocked], ['', '']);
  assert.deepEqual(remaining[apps.completed], [lead.user.id]);
  assert.match(
    (await commit(revocationScope, afterRevocation, [choice(apps.completed, first.user.id)])).error!
      .message,
    /Invalid screening assignments/,
  );
  assert.equal(
    ok(await commit(revocationScope, afterRevocation, [choice(apps.completed, lead.user.id)])),
    1,
  );
  const previous = ok(
    await lead.client
      .from('review_assignments')
      .select('state,completed_at')
      .eq('id', contribution.assignment)
      .single(),
  );
  assert.deepEqual(previous, { state: 'revoked', completed_at: contribution.saved.submitted_at });
  assert.equal((await preview(revocationScope)).applications.length, 1);

  const withdrawingAssignment = await seedAssignment(withdrawing, first);
  const beforeWithdrawal = await preview([withdrawing, apps.blocked]);
  const selectedReplacement = balanceScreeningAssignments(beforeWithdrawal)[withdrawing][0];
  const [withdrawn, closedForWithdrawal, addedForWithdrawal] = await Promise.all([
    applicant.client.rpc('withdraw_application', { p_id: withdrawing }),
    close(lead, withdrawingAssignment, 'revoked'),
    commit([withdrawing, apps.blocked], beforeWithdrawal, [
      choice(withdrawing, selectedReplacement),
    ]),
  ]);
  assert.equal(withdrawn.error, null);
  if (closedForWithdrawal.error) assert.match(closedForWithdrawal.error.message, /withdrawn/);
  if (addedForWithdrawal.error) assert.match(addedForWithdrawal.error.message, /Revision conflict/);
  assert.equal(
    (
      await sql`select id from public.review_assignments where application_id=${withdrawing} and state='active'`
    ).length,
    0,
  );
  assert.match(
    (
      await commit([withdrawing, apps.blocked], beforeWithdrawal, [
        choice(withdrawing, selectedReplacement),
      ])
    ).error!.message,
    /Revision conflict/,
  );
  assert.deepEqual(
    (await preview([withdrawing, apps.blocked])).applications.map(({ id }) => id),
    [apps.blocked],
  );
  console.log(
    'PASS screening shortfall, recusal, stale revocation and withdrawal, and preserved revoked completion',
  );

  const submit = (session: Session, assignment: string, revision = 0) =>
    session.client.rpc('save_review', {
      p_assignment_id: assignment,
      p_revision: revision,
      p_content: review(),
      p_submit: true,
    });
  const gate = async (app: string) =>
    ok(
      await lead.client.from('application_workflow').select('*').eq('application_id', app).single(),
    );
  const recusal = await seedAssignment(apps.recusal, first);
  const draftReview = ok(
    await first.client.rpc('save_review', {
      p_assignment_id: recusal,
      p_revision: 0,
      p_content: review(),
    }),
  );
  const kept = await complete(apps.recusal, owner);
  assert.ok(
    (
      await anon.rpc('close_screening_assignment', {
        p_assignment_id: recusal,
        p_state: 'recused',
      })
    ).error,
  );
  for (const [session, state] of [
    [lead, 'recused'],
    [first, 'revoked'],
    [second, 'recused'],
    [outsider, 'revoked'],
    [applicant, 'recused'],
  ] as const) {
    assert.match((await close(session, recusal, state)).error!.message, /unavailable/);
  }
  assert.match((await close(first, recusal, 'active')).error!.message, /Invalid/);
  assert.equal(ok(await close(first, recusal, 'recused')), apps.recusal);
  assert.match((await close(first, recusal, 'recused')).error!.message, /no longer active/);
  assert.match((await close(lead, kept.assignment, 'revoked')).error!.message, /already submitted/);
  assert.equal(
    ok(await first.client.from('applications').select('id').eq('id', apps.recusal)).length,
    0,
  );
  assert.equal(
    ok(await first.client.from('reviews').select('id').eq('id', draftReview.id)).length,
    0,
  );
  assert.match((await submit(first, recusal, draftReview.revision)).error!.message, /unavailable/);
  assert.equal((await gate(apps.recusal)).discussion_unlocked_at, null);
  assert.deepEqual(
    ok(
      await lead.client
        .from('audit_events')
        .select('actor_id,details')
        .eq('application_id', apps.recusal)
        .eq('event', 'Screening reviewer recused'),
    ),
    [
      {
        actor_id: first.user.id,
        details: { assignment_id: recusal, reviewer_id: first.user.id, cycle_id: cycle },
      },
    ],
  );
  const replacement = await preview([apps.recusal]);
  assert.deepEqual(replacement.applications[0].candidates, [lead.user.id]);
  assert.deepEqual(balanceScreeningAssignments(replacement)[apps.recusal], [lead.user.id]);
  assert.match(
    (await commit([apps.recusal], replacement, [choice(apps.recusal, first.user.id)])).error!
      .message,
    /Invalid screening assignments/,
  );
  ok(await commit([apps.recusal], replacement, [choice(apps.recusal, lead.user.id)]));
  const newAssignment = ok(
    await lead.client
      .from('review_assignments')
      .select('id')
      .eq('application_id', apps.recusal)
      .eq('reviewer_id', lead.user.id)
      .single(),
  );
  const saved = ok(await submit(lead, newAssignment.id));
  const frozen = await gate(apps.recusal);
  assert.deepEqual(
    new Set(frozen.contributing_assignment_ids),
    new Set([kept.assignment, newAssignment.id]),
  );
  assert.deepEqual(new Set(frozen.contributing_review_ids), new Set([kept.saved.id, saved.id]));
  assert.equal(
    ok(await lead.client.from('reviews').select('id').eq('application_id', apps.recusal)).length,
    2,
  );
  assert.match(
    (await close(lead, newAssignment.id, 'revoked')).error!.message,
    /already submitted/,
  );
  assert.deepEqual(await gate(apps.recusal), frozen);

  for (const state of ['recused', 'revoked'] as const) {
    const app = state === 'recused' ? apps.recuseRace : apps.revokeRace;
    const assignment = await seedAssignment(app, first);
    const previousReview = await complete(app, owner);
    const actor = state === 'recused' ? first : lead;
    const [closed, submitted] = await Promise.all([
      close(actor, assignment, state),
      submit(first, assignment),
    ]);
    assert.equal(Number(!closed.error) + Number(!submitted.error), 1);
    const after = await gate(app);
    const transition = ok(
      await lead.client
        .from('audit_events')
        .select('actor_id,details')
        .eq('application_id', app)
        .eq(
          'event',
          state === 'recused' ? 'Screening reviewer recused' : 'Screening assignment revoked',
        ),
    );
    if (closed.error) {
      assert.match(closed.error.message, /already submitted/);
      assert.deepEqual(
        new Set(after.contributing_assignment_ids),
        new Set([assignment, previousReview.assignment]),
      );
      assert.deepEqual(transition, []);
    } else {
      assert.match(submitted.error!.message, /unavailable/);
      assert.deepEqual(after.contributing_review_ids, []);
      assert.equal((await preview([app])).applications[0].missing, 1);
      assert.deepEqual(transition, [
        {
          actor_id: actor.user.id,
          details: { assignment_id: assignment, reviewer_id: first.user.id, cycle_id: cycle },
        },
      ]);
    }
  }
  console.log(
    'PASS assignment closure authorization, audit, replacement and final submission races',
  );

  const membership = (active: boolean, revision: number) =>
    lead.client.rpc('manage_membership', {
      p_organization_id: org,
      p_user_id: second.user.id,
      p_role: 'reviewer',
      p_active: active,
      p_revision: revision,
    });
  ok(await membership(true, 1));
  const scopeOfRace = [apps.membershipRace];
  const leaving = await seedAssignment(apps.membershipRace, first);
  const assigning = await preview(scopeOfRace);
  const [added, deactivated, recused] = await Promise.all([
    commit(scopeOfRace, assigning, [choice(apps.membershipRace, second.user.id)]),
    membership(false, 2),
    close(first, leaving, 'recused'),
  ]);
  ok(deactivated);
  ok(recused);
  if (added.error) assert.match(added.error.message, /Revision conflict/);
  const assignmentsAfter = ok(
    await lead.client
      .from('review_assignments')
      .select('state')
      .eq('application_id', apps.membershipRace)
      .eq('reviewer_id', second.user.id),
  );
  assert.deepEqual(assignmentsAfter, added.error ? [] : [{ state: 'revoked' }]);
  assert.equal((await preview(scopeOfRace)).applications[0].missing, 2);
  console.log(
    'PASS concurrent recusal, replacement and membership removal leave no active assignment',
  );
}
