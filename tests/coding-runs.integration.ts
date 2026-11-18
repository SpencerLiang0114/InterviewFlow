import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { processNext, pulse } from '../scripts/judge/queue';

export async function testCodingRuns(
  sql: postgres.Sql,
  app: string,
  assignment: string,
  questionId: string,
  org: string,
  actors: {
    applicant: string;
    interviewer: string;
    lead: string;
    otherApplicant: string;
    otherReviewer: string;
    foreign: string;
  },
) {
  // A rolled-back transaction gives this fixture its own worker lease, including when the real judge is online.
  await sql.begin(async (tx) => {
    // Supabase's postgres can administer the NOLOGIN role. Enable SET only in this rolled-back fixture.
    await tx`grant interviewflow_judge to current_user with set true`;
    const instance = randomUUID();
    await tx`delete from private.coding_worker`;
    const source = '#include <cstdio>\nint main(){int n; scanf("%d",&n); printf("%d",2*n);}';
    const start = (mode: string, text = source) =>
      tx`select public.start_coding_run(${assignment},${mode},${text},${questionId}) as id`;
    const read = (id: string) => tx`select * from public.read_coding_run(p_id => ${id})`;
    const neighbors = (id: string) => tx`select * from public.coding_submission_neighbors(${id})`;
    async function as(user: string) {
      await tx`set local role authenticated`;
      await tx`select set_config('request.jwt.claim.sub',${user},true)`;
    }
    await as(actors.applicant);
    await assert.rejects(
      tx.savepoint(() => start('examples')),
      /runner unavailable/,
    );
    for (const role of ['anon', 'authenticated', 'service_role']) {
      for (const fn of [
        'judge_pulse(uuid)',
        'judge_disconnect(uuid)',
        'judge_claim(uuid)',
        'judge_finish(uuid,uuid,jsonb)',
      ]) {
        const [permission] =
          await tx`select has_function_privilege(${role}, ${'private.' + fn}, 'EXECUTE') as allowed`;
        assert.equal(permission.allowed, false, role + ' can execute ' + fn);
      }
    }
    await tx`set local role interviewflow_judge`;
    const extraFunctions = await tx`select p.proname from pg_proc p
      where p.pronamespace = 'private'::regnamespace and p.prosecdef
      and has_function_privilege(p.oid, 'EXECUTE')
      and p.proname not in ('judge_pulse','judge_disconnect','judge_claim','judge_finish')`;
    assert.deepEqual([...extraFunctions], []);
    await assert.rejects(
      tx.savepoint(() => tx`select source from private.coding_runs`),
      /permission denied/,
    );
    await assert.rejects(
      tx.savepoint(() => tx`select private_cases from public.coding_questions`),
      /permission denied/,
    );
    assert.equal(await pulse(tx, instance), true);
    assert.equal(await pulse(tx, randomUUID()), false);
    await as(actors.otherApplicant);
    await assert.rejects(
      tx.savepoint(() => start('examples')),
      /Interview unavailable/,
    );
    await as(actors.applicant);
    await assert.rejects(
      tx.savepoint(() => start('examples', 'x'.repeat(65537))),
      /Invalid coding run/,
    );
    await assert.rejects(
      tx.savepoint(() => tx`select * from private.coding_runs`),
      /permission denied/,
    );
    const [{ id: example }] = await start('examples');
    assert.equal((await start('examples'))[0].id, example);
    await assert.rejects(
      tx.savepoint(() => start('submit')),
      /current coding run/,
    );
    assert.equal((await read(example))[0].status, 'queued');
    await as(actors.interviewer);
    assert.equal((await read(example)).length, 0);
    await tx`reset role`;
    await tx`update private.coding_worker set online_until = now() - interval '1 second'`;
    await as(actors.applicant);
    assert.equal((await read(example))[0].status, 'unavailable');
    await tx`reset role`;
    const replacement = randomUUID();
    assert.equal(await pulse(tx, replacement), true);
    assert.equal(await processNext(tx, instance), false);
    const [{ id: older }] = await tx`insert into private.coding_runs
      (assignment_id,question_id,worker_id,mode,source,created_at,expires_at,status)
      values(${assignment},${questionId},${instance},'submit',${source},now()-interval '1 minute',now(),'unavailable') returning id`;
    await as(actors.applicant);
    const [{ id: submission }] = await start('submit');
    const record = (await read(submission))[0];
    assert.equal(record.source, source);
    assert.equal(record.question_revision, 1);
    assert.equal(record.question_id, questionId);
    for (const actor of [actors.interviewer, actors.lead, actors.applicant]) {
      await as(actor);
      assert.equal((await read(submission))[0].assignment_id, assignment);
      const [latest] = await neighbors(submission);
      assert.equal(latest.older, older);
      assert.equal(latest.newer, null);
      assert.equal((await neighbors(older))[0].newer, submission);
      assert.equal((await neighbors(example)).length, 0);
    }
    for (const actor of [actors.foreign, actors.otherReviewer, actors.otherApplicant]) {
      await as(actor);
      assert.equal((await read(submission)).length, 0);
      assert.equal((await neighbors(submission)).length, 0);
    }
    await tx`reset role`;
    if (process.env.CODING_JUDGE_TEST_DOCKER === '1') {
      await tx`set local role interviewflow_judge`;
      assert.equal(await processNext(tx, replacement), true);
      await tx`reset role`;
      const [finished] =
        await tx`select result,status from private.coding_runs where id=${submission}`;
      assert.equal(finished.status, 'completed');
      assert.equal(finished.result.verdict, 'pass');
      assert.deepEqual(finished.result.cases[1], { kind: 'private', index: 1, verdict: 'pass' });
    }
    // Closing evaluation immediately removes the editor; staff can still see the effective status.
    await tx`update public.interview_assignments set submitted_at=now() where id=${assignment}`;
    await as(actors.applicant);
    assert.equal((await read(submission)).length, 0);
    await as(actors.interviewer);
    assert.equal(
      (await read(submission))[0].status,
      process.env.CODING_JUDGE_TEST_DOCKER === '1' ? 'completed' : 'unavailable',
    );
    await tx`reset role`;
    await tx`update public.interview_assignments set submitted_at=null where id=${assignment}`;
    await tx`update public.interview_assignments set state='revoked' where id=${assignment}`;
    for (const actor of [actors.applicant, actors.interviewer, actors.lead]) {
      await as(actor);
      assert.equal((await read(submission)).length, 0);
      assert.equal((await neighbors(submission)).length, 0);
    }
    await as(actors.applicant);
    await assert.rejects(
      tx.savepoint(() => start('submit')),
      /Interview unavailable/,
    );
    await tx`reset role`;
    assert.equal(await processNext(tx, replacement), false);
    const [erased] =
      await tx`select private.erase_application(${app},${org},${actors.applicant},'request') as outcome`;
    assert.equal(erased.outcome, 'deleted');
    assert.equal(
      (await tx`select id from private.coding_runs where assignment_id=${assignment}`).length,
      0,
    );
    await tx.rollback();
  });
  console.log('PASS judge ownership, retries, private projection, revocation, outage and erasure');
}
