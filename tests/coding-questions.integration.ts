import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { CYCLE, draft, review, rubric } from '../scripts/fixtures';
import type { login } from './auth';
import { testCodingRuns } from './coding-runs.integration';

type Session = Awaited<ReturnType<typeof login>>;
const question = {
  title: 'Double the number',
  prompt: 'Print twice the input.',
  input_format: 'One integer.',
  output_format: 'One integer.',
  examples: [{ input: '3', output: '6' }],
  private_cases: [{ input: '49017', output: '98034' }],
};

function ok<T>(result: { data: T; error: unknown }): NonNullable<T> {
  assert.equal(result.error, null, JSON.stringify(result.error));
  assert.notEqual(result.data, null);
  return result.data!;
}

export async function testCodingQuestions(
  sql: ReturnType<typeof postgres>,
  lead: Session,
  first: Session,
  second: Session,
  applicant: Session,
  otherApplicant: Session,
  foreign: Session,
) {
  const org = randomUUID();
  const cycle = randomUUID();
  await sql`insert into public.organizations(id,slug,name,description,contact_email)
    values(${org},${org},'Coding tests','Test','coding@example.test')`;
  for (const [index, actor] of [lead, first, second].entries()) {
    await sql`insert into public.memberships(organization_id,user_id,role,display_name)
      values(${org},${actor.user.id},${index === 0 ? 'owner' : 'reviewer'},${'Reviewer ' + index})`;
  }
  await sql`insert into public.cycles(id,organization_id,slug,title,state,deadline,eligibility,subteams,form_definition)
    select ${cycle},${org},'coding','Coding cycle','open',now()+interval '1 day',
      eligibility,subteams,form_definition from public.cycles where id=${CYCLE}`;
  await sql`insert into public.cycle_rubrics(cycle_id,definition)
    select ${cycle}, definition from public.cycle_rubrics where cycle_id=${CYCLE}`;

  async function prepare(candidate: Session, interviewer: Session) {
    const app = ok(await candidate.client.rpc('start_application', { p_cycle_id: cycle }));
    ok(
      await candidate.client.rpc('save_application', { p_id: app, p_revision: 0, p_data: draft() }),
    );
    ok(await candidate.client.rpc('submit_application', { p_id: app, p_revision: 1 }));
    for (const actor of [first, second]) {
      const [screening] =
        await sql`insert into public.review_assignments(organization_id,application_id,reviewer_id)
        values(${org},${app},${actor.user.id}) returning id`;
      ok(
        await actor.client.rpc('save_review', {
          p_assignment_id: screening.id,
          p_content: review(),
          p_revision: 0,
          p_submit: true,
        }),
      );
    }
    const assignment = ok(
      await lead.client.rpc('assign_interview', {
        p_application_id: app,
        p_interviewer_id: interviewer.user.id,
        p_rubric: rubric,
      }),
    );
    return { app, assignment };
  }
  const a = await prepare(applicant, first);
  const b = await prepare(otherApplicant, second);
  const bank = (actor: Session) =>
    actor.client.from('coding_questions').select('*').eq('organization_id', org);
  const snapshot = (actor: Session, assignment: string) =>
    actor.client.from('interview_coding_questions').select('*').eq('assignment_id', assignment);
  const prompt = (actor: Session, app: string) =>
    actor.client.rpc('own_coding_question', { p_application_id: app });
  const add = (actor: Session, assignment: string) =>
    actor.client.rpc('assign_coding_question', {
      p_assignment_id: assignment,
      p_new_question: question,
    });
  assert.deepEqual(ok(await prompt(applicant, a.app)), []);
  for (const actor of [second, foreign, applicant])
    assert.ok((await add(actor, a.assignment)).error);
  ok(await add(lead, a.assignment));
  assert.equal(
    ok(await applicant.client.rpc('join_interview_room', { p_application_id: a.app })),
    a.assignment,
  );
  assert.ok(
    (await otherApplicant.client.rpc('join_interview_room', { p_application_id: a.app })).error,
  );
  const questions = ok(await bank(second));
  assert.equal(questions.length, 1);
  const saved = questions[0];
  assert.deepEqual(saved.private_cases, question.private_cases);

  const select = (actor: Session, assignment: string, id = saved.id, revision = 1) =>
    actor.client.rpc('assign_coding_question', {
      p_assignment_id: assignment,
      p_question_id: id,
      p_revision: revision,
    });
  // A valid question from another bank cannot be attached by substituting its ID.
  const foreignOrg = ok(
    await foreign.client
      .from('memberships')
      .select('organization_id')
      .eq('user_id', foreign.user.id)
      .eq('active', true)
      .limit(1)
      .single(),
  ).organization_id;
  const foreignId = ok(
    await foreign.client.rpc('save_coding_question', {
      p_org_id: foreignOrg,
      p_definition: question,
    }),
  );
  assert.ok((await select(second, b.assignment, foreignId)).error);
  assert.ok((await select(second, b.assignment, saved.id, 2)).error);
  const raced = await Promise.all([select(second, b.assignment), select(lead, b.assignment)]);
  assert.equal(raced.filter((result) => !result.error).length, 1);
  const release = (actor: Session, assignment: string, id: string) =>
    actor.client.rpc('release_coding_question', { p_assignment_id: assignment, p_question_id: id });
  for (const actor of [second, foreign, applicant])
    assert.ok((await release(actor, a.assignment, saved.id)).error);
  assert.deepEqual(ok(await prompt(applicant, a.app)), []);
  const held = await applicant.client.rpc('start_coding_run', {
    p_assignment_id: a.assignment,
    p_question_id: saved.id,
    p_source: 'int main(){}',
    p_mode: 'examples',
  });
  assert.match(held.error!.message, /Interview unavailable/);
  ok(await release(first, a.assignment, saved.id));
  ok(await release(lead, a.assignment, saved.id));
  ok(await release(lead, b.assignment, saved.id));

  const edit = {
    ...question,
    prompt: 'Print three times the input.',
    examples: [{ input: '3', output: '9' }],
    private_cases: [{ input: '5', output: '15' }],
  };
  const change = { p_definition: edit, p_org_id: org, p_question_id: saved.id, p_revision: 1 };
  ok(await second.client.rpc('save_coding_question', change));
  assert.ok((await first.client.rpc('save_coding_question', change)).error);
  assert.equal(ok(await bank(first))[0].revision, 2);
  for (const [assignment, reviewer] of [
    [a.assignment, first],
    [b.assignment, second],
  ] as const) {
    const [copy] = ok(await snapshot(reviewer, assignment));
    assert.equal(copy.question_revision, 1);
    assert.equal(copy.prompt, question.prompt);
    assert.deepEqual(copy.private_cases, question.private_cases);
    assert.deepEqual(copy.examples, question.examples);
  }
  const { private_cases: hidden, ...visible } = question;
  assert.deepEqual(ok(await prompt(applicant, a.app)), [
    {
      assignment_id: a.assignment,
      question_id: saved.id,
      question_revision: 1,
      ...visible,
      starter_code: '',
      driver_code: '',
      comparison: 'text',
    },
  ]);
  for (const actor of [foreign, otherApplicant, applicant]) {
    assert.deepEqual(ok(await bank(actor)), []);
    assert.deepEqual(ok(await snapshot(actor, a.assignment)), []);
    assert.ok((await actor.client.rpc('save_coding_question', change)).error);
  }
  assert.deepEqual(ok(await prompt(otherApplicant, a.app)), []);
  assert.deepEqual(ok(await prompt(applicant, b.app)), []);
  assert.deepEqual(ok(await snapshot(second, a.assignment)), []);
  assert.ok(
    (
      await applicant.client
        .from('interview_coding_questions')
        .update({ private_cases: hidden })
        .eq('assignment_id', a.assignment)
    ).error,
  );
  await assert.rejects(
    sql`update public.interview_coding_questions set title='Changed' where assignment_id=${a.assignment}`,
    /immutable/,
  );
  assert.ok(
    (
      await first.client.rpc('save_coding_question', {
        p_org_id: org,
        p_definition: { ...question, examples: [{ input: '3', output: '6', secret: 'extra' }] },
      })
    ).error,
  );
  ok(
    await first.client.rpc('assign_coding_question', {
      p_assignment_id: a.assignment,
      p_new_question: {
        ...question,
        title: 'Second question',
        starter_code: '// second',
        private_cases: [],
      },
    }),
  );
  const extra = ok(await bank(first)).find((q) => q.title === 'Second question')!;
  assert.equal(ok(await prompt(applicant, a.app)).length, 1);
  ok(await release(lead, a.assignment, extra.id));
  assert.equal(ok(await prompt(applicant, a.app))[1].starter_code, '// second');
  await testCodingRuns(sql, a.app, a.assignment, saved.id, org, {
    applicant: applicant.user.id,
    interviewer: first.user.id,
    lead: lead.user.id,
    otherApplicant: otherApplicant.user.id,
    otherReviewer: second.user.id,
    foreign: foreign.user.id,
  });
  ok(
    await lead.client.rpc('close_interview', { p_assignment_id: a.assignment, p_state: 'revoked' }),
  );
  assert.deepEqual(ok(await prompt(applicant, a.app)), []);
  assert.deepEqual(ok(await snapshot(first, a.assignment)), []);
  assert.ok((await add(first, a.assignment)).error);
  ok(
    await second.client.rpc('save_interview', {
      p_assignment_id: b.assignment,
      p_revision: 0,
      p_content: review(),
      p_submit: true,
    }),
  );
  assert.deepEqual(ok(await prompt(otherApplicant, b.app)), []);
  console.log(
    'PASS team coding question reuse, immutable snapshots, applicant projection and revoked access',
  );
}
