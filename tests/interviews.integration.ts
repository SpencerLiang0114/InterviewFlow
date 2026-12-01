import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { CYCLE, draft, review, rubric } from '../scripts/fixtures';
import type { login } from './auth';

type Session = Awaited<ReturnType<typeof login>>;

function ok<T>(result: { data: T; error: unknown }): NonNullable<T> {
  assert.equal(result.error, null, JSON.stringify(result.error));
  assert.notEqual(result.data, null);
  return result.data!;
}

export async function testInterviews(
  sql: ReturnType<typeof postgres>,
  lead: Session,
  first: Session,
  second: Session,
  interviewer: Session,
  outsider: Session,
  applicant: Session,
) {
  const org = randomUUID();
  const cycle = randomUUID();
  await sql`insert into public.organizations(id,slug,name,description,contact_email)
    values(${org},${org},'Interview tests','Test','test@example.test')`;
  await sql`insert into public.memberships(organization_id,user_id,role,display_name) values
    (${org},${lead.user.id},'owner','Owner'),
    (${org},${first.user.id},'reviewer','First reviewer'),
    (${org},${second.user.id},'reviewer','Second reviewer'),
    (${org},${interviewer.user.id},'reviewer','Interviewer')`;
  await sql`insert into public.cycles(id,organization_id,slug,title,state,deadline,eligibility,subteams,form_definition)
    select ${cycle},${org},'interviews','Interview cycle','open',now()+interval '1 day',
      eligibility,subteams,form_definition from public.cycles where id=${CYCLE}`;
  await sql`insert into public.cycle_rubrics(cycle_id,definition)
    select ${cycle}, definition from public.cycle_rubrics where cycle_id=${CYCLE}`;

  const app = ok(await applicant.client.rpc('start_application', { p_cycle_id: cycle }));
  ok(await applicant.client.rpc('save_application', { p_id: app, p_revision: 0, p_data: draft() }));
  const receipt = ok(
    await applicant.client.rpc('submit_application', { p_id: app, p_revision: 1 }),
  );
  const assign = (actor: Session, member: Session, definition?: typeof rubric) =>
    actor.client.rpc('assign_interview', {
      p_application_id: app,
      p_interviewer_id: member.user.id,
      p_rubric: definition,
    });
  const decisionReady = (actor: Session) =>
    actor.client.rpc('complete_interview', { p_application_id: app });
  const workflow = async () =>
    ok(
      await lead.client.from('application_workflow').select('*').eq('application_id', app).single(),
    );
  const queue = async (actor: Session, mine = false, completion = '') =>
    ok(
      await actor.client.rpc('staff_queue', {
        p_org_id: org,
        p_cycle_id: cycle,
        p_my_reviews: mine,
        p_filters: { completion },
      }),
    ) as {
      rows: {
        completed: number;
        required: number;
        stage: string;
        myOpenInterview: boolean;
        interviewStatus: string | null;
      }[];
      continueId: string | null;
    };

  assert.match(
    (await assign(lead, interviewer, rubric)).error?.message ?? '',
    /Complete screening/,
  );
  assert.ok((await decisionReady(lead)).error);
  for (const actor of [first, second]) {
    const [assignment] =
      await sql`insert into public.review_assignments(organization_id,application_id,reviewer_id)
      values(${org},${app},${actor.user.id}) returning id`;
    ok(
      await actor.client.rpc('save_review', {
        p_assignment_id: assignment.id,
        p_content: review(),
        p_revision: 0,
        p_submit: true,
      }),
    );
  }
  const frozen = await workflow();
  assert.equal(frozen.stage, 'deliberation');

  for (const actor of [first, outsider, applicant])
    assert.ok((await assign(actor, interviewer, rubric)).error);
  assert.ok((await assign(lead, outsider, rubric)).error);
  assert.ok((await assign(lead, applicant, rubric)).error);
  assert.ok((await assign(lead, interviewer, [])).error);
  assert.ok((await assign(lead, interviewer)).error);
  const concurrent = await Promise.all([
    assign(lead, interviewer, rubric),
    assign(lead, interviewer, rubric),
  ]);
  assert.equal(concurrent.filter((result) => !result.error).length, 1);
  const original = concurrent.find((result) => !result.error)!.data!;
  const spoken = [
    {
      id: 'spoken-first',
      label: 'First **prompt**',
      hint: 'Paragraph?\n\n- Parent\n  - Child\n\n```text\n## Example\n```',
    },
    { id: 'spoken-second', label: 'Second prompt', hint: '' },
  ];
  const savePrompts = (
    actor: Session,
    assignmentId: string,
    revision: number,
    questions = spoken,
  ) =>
    actor.client.rpc('save_spoken_questions', {
      p_assignment_id: assignmentId,
      p_revision: revision,
      p_questions: questions,
    });
  for (const actor of [lead, first, applicant, outsider])
    assert.ok((await savePrompts(actor, original, 0)).error);
  assert.equal(ok(await savePrompts(interviewer, original, 0)), 1);
  assert.match(
    (await savePrompts(interviewer, original, 0)).error?.message ?? '',
    /Revision conflict/,
  );
  assert.ok((await savePrompts(interviewer, original, 1, [spoken[0], spoken[0]])).error);
  assert.deepEqual(
    ok(
      await interviewer.client
        .from('interview_assignments')
        .select('spoken_questions')
        .eq('id', original)
        .single(),
    ).spoken_questions,
    spoken,
  );
  assert.deepEqual(
    ok(
      await applicant.client
        .from('interview_assignments')
        .select('spoken_questions')
        .eq('id', original),
    ),
    [],
  );
  assert.equal(ok(await savePrompts(interviewer, original, 1, [spoken[1], spoken[0]])), 2);
  const notes = { 'spoken-first': 'Initial answer', 'spoken-second': 'Follow-up' };
  const saveNotes = (
    actor: Session,
    assignmentId: string,
    revision: number,
    questionsRevision: number,
    content: Record<string, string> = notes,
  ) =>
    actor.client.rpc('save_interview_notes', {
      p_assignment_id: assignmentId,
      p_revision: revision,
      p_questions_revision: questionsRevision,
      p_notes: content,
    });
  for (const actor of [lead, first, applicant, outsider])
    assert.ok((await saveNotes(actor, original, 0, 2)).error);
  assert.equal(ok(await saveNotes(interviewer, original, 0, 2)), 1);
  // An identical retry after a lost response is idempotent; competing text cannot overwrite it.
  assert.equal(ok(await saveNotes(interviewer, original, 0, 2)), 1);
  assert.ok(
    (await saveNotes(interviewer, original, 0, 2, { ...notes, 'spoken-first': 'Stale edit' }))
      .error,
  );
  assert.ok((await saveNotes(interviewer, original, 1, 1)).error);
  assert.ok((await saveNotes(interviewer, original, 1, 2, { unknown: 'Invalid prompt' })).error);
  assert.ok(
    (await saveNotes(interviewer, original, 1, 2, { 'spoken-first': 'x'.repeat(10001) })).error,
  );
  assert.deepEqual(
    ok(
      await lead.client
        .from('interview_assignments')
        .select('spoken_notes')
        .eq('id', original)
        .single(),
    ).spoken_notes,
    notes,
  );
  for (const actor of [first, applicant, outsider])
    assert.deepEqual(
      ok(
        await actor.client.from('interview_assignments').select('spoken_notes').eq('id', original),
      ),
      [],
    );
  assert.equal(ok(await savePrompts(interviewer, original, 2, spoken)), 3);
  assert.deepEqual(
    ok(
      await lead.client
        .from('interview_assignments')
        .select('spoken_notes')
        .eq('id', original)
        .single(),
    ).spoken_notes,
    notes,
  );
  assert.equal(
    ok(await saveNotes(interviewer, original, 1, 3, { ...notes, 'spoken-first': '' })),
    2,
  );
  assert.equal(ok(await savePrompts(interviewer, original, 3, [spoken[1]])), 4);
  assert.deepEqual(
    ok(
      await lead.client
        .from('interview_assignments')
        .select('spoken_notes')
        .eq('id', original)
        .single(),
    ).spoken_notes,
    { 'spoken-second': 'Follow-up' },
  );
  const myQueue = await queue(interviewer, true);
  assert.equal(myQueue.rows.length, 1);
  const { completed, required, stage, myOpenInterview } = myQueue.rows[0];
  assert.deepEqual(
    { completed, required, stage, myOpenInterview },
    {
      completed: 2,
      required: 2,
      stage: 'interview',
      myOpenInterview: true,
    },
  );
  assert.equal(myQueue.continueId, app);
  assert.equal((await queue(interviewer, true, 'incomplete')).rows.length, 1);
  assert.equal((await queue(interviewer, true, 'complete')).rows.length, 0);
  assert.equal((await queue(lead)).rows[0].interviewStatus, 'assigned');
  assert.equal(ok(await interviewer.client.rpc('next_review_cycle', { p_org_id: org })), cycle);
  const openRooms = async (actor: Session) => ok(await actor.client.rpc('own_open_interviews'));
  assert.deepEqual(
    (await openRooms(applicant)).find((row) => row.application_id === app),
    { application_id: app },
  );
  for (const actor of [lead, interviewer, outsider]) {
    assert.ok(!(await openRooms(actor)).some((row) => row.application_id === app));
  }
  await assert.rejects(
    sql`update public.interview_rubrics set definition='[]' where cycle_id=${cycle}`,
    /frozen/,
  );

  const privateDraft = review();
  privateDraft.criteria.motivation.note = 'PRIVATE_INTERVIEW_DRAFT';
  const evaluation = (actor: Session, assignmentId: string) =>
    actor.client.from('interview_evaluations').select('*').eq('assignment_id', assignmentId);
  const save = (
    actor: Session,
    assignmentId: string,
    revision: number,
    submit = false,
    content = privateDraft,
  ) =>
    actor.client.rpc('save_interview', {
      p_assignment_id: assignmentId,
      p_revision: revision,
      p_submit: submit,
      p_content: content,
    });
  const close = (actor: Session, assignmentId: string, state: 'recused' | 'revoked') =>
    actor.client.rpc('close_interview', { p_assignment_id: assignmentId, p_state: state });

  assert.equal(ok(await save(interviewer, original, 0)).revision, 1);
  assert.equal(ok(await evaluation(interviewer, original))[0].status, 'draft');
  for (const actor of [lead, first, applicant, outsider]) {
    assert.deepEqual(ok(await evaluation(actor, original)), []);
    assert.ok((await save(actor, original, 1, true)).error);
  }
  assert.match(
    (await save(interviewer, original, 0, true)).error?.message ?? '',
    /Revision conflict/,
  );
  assert.ok((await decisionReady(lead)).error);
  assert.ok((await close(first, original, 'recused')).error);
  assert.ok((await close(interviewer, original, 'revoked')).error);
  ok(await close(interviewer, original, 'recused'));
  assert.ok(!(await openRooms(applicant)).some((row) => row.application_id === app));
  assert.equal((await queue(lead)).rows[0].interviewStatus, 'unassigned');
  assert.ok((await savePrompts(interviewer, original, 4)).error);
  assert.ok((await saveNotes(interviewer, original, 3, 4)).error);
  assert.equal((await queue(interviewer, true)).rows.length, 0);
  assert.deepEqual(ok(await evaluation(interviewer, original)), []);
  assert.ok((await save(interviewer, original, 1, true)).error);
  assert.ok((await assign(lead, interviewer)).error);
  assert.match(
    (
      await assign(
        lead,
        first,
        rubric.map((criterion) => ({ ...criterion, name: 'Changed' })),
      )
    ).error?.message ?? '',
    /frozen/,
  );

  const revoked = ok(await assign(lead, first));
  ok(await close(lead, revoked, 'revoked'));
  assert.ok((await save(first, revoked, 0, true)).error);
  const deactivated = ok(await assign(lead, second));
  ok(await save(second, deactivated, 0));
  ok(
    await lead.client.rpc('manage_membership', {
      p_organization_id: org,
      p_user_id: second.user.id,
      p_revision: 0,
      p_role: 'reviewer',
      p_active: false,
    }),
  );
  assert.ok((await save(second, deactivated, 1, true)).error);
  assert.deepEqual(ok(await evaluation(second, deactivated)), []);
  ok(
    await lead.client.rpc('manage_membership', {
      p_organization_id: org,
      p_user_id: second.user.id,
      p_revision: 1,
      p_role: 'reviewer',
      p_active: true,
    }),
  );
  assert.ok((await save(second, deactivated, 1, true)).error);
  assert.deepEqual(ok(await evaluation(second, deactivated)), []);

  const final = ok(await assign(lead, lead));
  assert.equal(ok(await savePrompts(lead, final, 0)), 1);
  assert.equal(ok(await saveNotes(lead, final, 0, 1)), 1);
  assert.ok(
    (
      await lead.client.rpc('save_interview_with_notes', {
        p_assignment_id: final,
        p_revision: 0,
        p_content: privateDraft,
        p_submit: true,
        p_notes_revision: 0,
      })
    ).error,
  );
  const incomplete = review();
  incomplete.recommendation = '';
  assert.ok((await save(lead, final, 0, true, incomplete)).error);
  const submitted = await Promise.all([save(lead, final, 0, true), save(lead, final, 0, true)]);
  assert.deepEqual(ok(submitted[0]), ok(submitted[1]));
  assert.ok((await savePrompts(lead, final, 1)).error);
  assert.ok(
    (await saveNotes(lead, final, 1, 1, { 'spoken-first': 'Changed after submission' })).error,
  );
  const frozenNotes = ok(await evaluation(lead, final))[0];
  assert.deepEqual(frozenNotes.spoken_questions, spoken);
  assert.deepEqual(frozenNotes.spoken_notes, notes);
  assert.deepEqual(
    ok(
      await lead.client
        .from('interview_assignments')
        .select('spoken_questions')
        .eq('id', final)
        .single(),
    ).spoken_questions,
    spoken,
  );
  assert.match((await save(lead, final, 1)).error?.message ?? '', /immutable/);
  assert.ok((await close(lead, final, 'revoked')).error);
  await assert.rejects(
    sql`delete from public.interview_evaluations where assignment_id=${final}`,
    /immutable/,
  );
  assert.equal(ok(await evaluation(lead, final))[0].status, 'submitted');
  for (const actor of [first, second, interviewer, applicant, outsider])
    assert.deepEqual(ok(await evaluation(actor, final)), []);

  ok(
    await lead.client.rpc('manage_membership', {
      p_organization_id: org,
      p_user_id: interviewer.user.id,
      p_revision: 0,
      p_role: 'lead',
      p_active: true,
    }),
  );
  assert.equal(ok(await evaluation(interviewer, final))[0].status, 'submitted');
  assert.deepEqual(ok(await evaluation(interviewer, original)), []);
  assert.ok((await decisionReady(first)).error);
  assert.equal((await queue(lead)).rows[0].interviewStatus, 'submitted');
  assert.ok(!(await openRooms(applicant)).some((row) => row.application_id === app));
  assert.equal((await decisionReady(lead)).error, null);
  assert.equal((await decisionReady(lead)).error, null);
  assert.deepEqual(await workflow(), { ...frozen, stage: 'decision_ready' });
  const leadQueue = await queue(lead);
  assert.equal(leadQueue.rows[0].completed, 2);
  assert.equal(leadQueue.rows[0].required, 2);
  const events = ok(
    await lead.client.from('audit_events').select('event').eq('application_id', app),
  );
  assert.equal(events.filter(({ event }) => event === 'Interview evaluation submitted').length, 1);
  assert.equal(
    events.filter(({ event }) => event === 'Application marked decision-ready').length,
    1,
  );
  assert.equal((await applicant.client.rpc('withdraw_application', { p_id: app })).error, null);
  assert.ok((await decisionReady(lead)).error);
  assert.ok((await assign(lead, lead)).error);
  assert.deepEqual(ok(await evaluation(lead, final)), []);
  assert.deepEqual(
    ok(await applicant.client.from('applications').select('snapshot').eq('id', app).single())
      .snapshot,
    receipt.snapshot,
  );
  console.log(
    'PASS interview stage guards, rubric freeze, access, recusal/revocation, races and screening isolation',
  );
}
