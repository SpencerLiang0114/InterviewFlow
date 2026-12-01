import assert from 'node:assert/strict';
import type { Sql } from 'postgres';
import type { Database } from '../src/lib/database.types';
import type { StaffQueue } from '../src/modules/reviews/service';
import { ORG, OTHER_ORG, OTHER_CYCLE, CYCLE, id } from '../scripts/fixtures';
import type { login } from './auth';
import { createQueueCycles } from './queue-fixtures';

type Client = Awaited<ReturnType<typeof login>>['client'];
type QueueArgs = Database['public']['Functions']['staff_queue']['Args'];

export async function testStaffQueue(
  sql: Sql,
  lead: Client,
  reviewer: Client,
  foreign: Client,
  applicant: Client,
) {
  const size = 1052;
  const [cycle, ...smallCycles] = await createQueueCycles(sql, [size, 200, 200]);
  const args = { p_org_id: ORG, p_cycle_id: cycle };
  const read = async <T = StaffQueue>(client: Client, options: Partial<QueueArgs> = {}) => {
    const { data, error } = await client.rpc('staff_queue', { ...args, ...options });
    assert.equal(error, null);
    return data as T;
  };
  const applications = await sql<{ id: string; name: string }[]>`
    select id, snapshot->>'preferred_name' as name from public.applications
    where cycle_id = ${cycle} order by submitted_at desc, id`;
  const first = await read(lead);
  const deep = await read(lead, { p_page: 21 });
  const last = await read(lead, { p_page: 2_147_483_647 });
  assert.equal(first.total, size);
  assert.equal(first.filtered, size);
  assert.equal(first.pages, 22);
  assert.deepEqual(
    first.rows.map((r) => r.id),
    applications.slice(0, 50).map((r) => r.id),
  );
  assert.deepEqual(
    deep.rows.map((r) => r.id),
    applications.slice(1000, 1050).map((r) => r.id),
  );
  assert.deepEqual(
    last.rows.map((r) => r.id),
    applications.slice(1050).map((r) => r.id),
  );
  assert.equal(last.page, 22);
  assert.equal(first.views.all, size);
  const [{ assignments, unassigned, awaiting }] = await sql<
    {
      assignments: number;
      unassigned: number;
      awaiting: number;
    }[]
  >`
    select sum(assignment_count)::integer as assignments,
      (count(*) filter (where stage = 'screening' and assigned < 2))::integer as unassigned,
      (count(*) filter (where stage = 'screening' and assigned = 2 and completed < 2))::integer as awaiting
    from (
      select a.id, w.stage, count(r.id) as assignment_count,
        count(*) filter (where r.state = 'active' or r.completed_at is not null) as assigned,
        count(r.completed_at) as completed
      from public.applications a join public.application_workflow w on w.application_id = a.id
      left join public.review_assignments r on r.application_id = a.id
      where a.cycle_id = ${cycle} group by a.id, w.stage
    ) progress`;
  assert.ok(assignments > 1000);
  assert.deepEqual(first.views, {
    all: size,
    unassigned,
    awaiting,
    ready: 0,
    interview: 0,
    pending: 1,
    published: 0,
  });
  assert.equal(first.staff.length, 2);

  const needle = await read(lead, {
    p_filters: { q: '% needle', subteam: 'design', reviewer: id('reviewer:2'), view: 'pending' },
  });
  assert.equal(needle.filtered, 1);
  assert.equal(needle.rows[0].name, 'Queue Applicant 1052 % Needle');
  const completed = await read(lead, {
    p_filters: { q: '1050', stage: 'screening', view: 'awaiting' },
  });
  assert.equal(completed.filtered, 1);
  assert.equal(completed.rows[0].completed, 1);
  assert.equal(completed.rows[0].openSlots, 0);
  assert.deepEqual(
    completed.rows[0].reviewers.map((r) => r.id),
    [id('reviewer:2')],
  );
  assert.equal((await read(lead, { p_filters: { completion: 'complete' } })).filtered, 0);
  assert.equal((await read(lead, { p_filters: { q: '%' } })).filtered, 2);
  const oldest = await read(lead, { p_filters: { q: 'queue applicant 0001' } });
  assert.equal(oldest.filtered, 1);
  assert.ok(applications.findIndex((r) => r.id === oldest.rows[0].id) >= 1000);
  assert.deepEqual(
    (await read(lead, { p_filters: { sort: 'oldest' } })).rows.map((r) => r.id),
    (
      await sql<{ id: string }[]>`select id from public.applications where cycle_id = ${cycle}
      order by submitted_at asc, id limit 50`
    ).map((r) => r.id),
  );

  const mine = await read(reviewer, { p_filters: { sort: 'name' }, p_page: 21 });
  assert.equal(mine.total, 1050);
  assert.equal(mine.myCompleted, 524);
  const personalDone = await read(reviewer, { p_filters: { completion: 'complete' } });
  assert.equal(personalDone.filtered, mine.myCompleted);
  assert.ok(personalDone.rows.every((r) => r.myCompleted && r.decisionStatus === null));
  assert.equal(
    (await read(reviewer, { p_filters: { completion: 'incomplete' } })).filtered,
    mine.total - mine.myCompleted,
  );
  assert.equal(mine.rows.length, 50);
  assert.equal(mine.rows.at(-1)?.name, 'Queue Applicant 1051 % Needle');
  assert.equal(mine.continueId, applications.find((r) => r.name === 'Queue Applicant 0001')?.id);

  const target = applications[1000].id;
  const detail = await read<{
    rows: { id: string }[];
    position: number;
    total: number;
    previousId: string;
    nextId: string;
    nextReviewId: string;
  }>(lead, { p_application_id: target });
  assert.equal(detail.position, 1001);
  assert.equal(detail.total, size);
  assert.deepEqual(
    detail.rows.map((r) => r.id),
    deep.rows.map((r) => r.id),
  );
  assert.equal(detail.previousId, applications[999].id);
  assert.equal(detail.nextId, applications[1001].id);
  const beforeBoundary = await read<{ nextReviewId: string }>(reviewer, {
    p_application_id: applications.find((r) => r.name === 'Queue Applicant 0050')?.id,
    p_filters: { sort: 'name' },
  });
  assert.equal(
    beforeBoundary.nextReviewId,
    applications.find((r) => r.name === 'Queue Applicant 0051')?.id,
  );
  assert.ok(!JSON.stringify(first).includes('answers'));
  assert.ok(!JSON.stringify(detail).includes('snapshot'));

  for (const smallCycle of smallCycles) {
    const small = await read(lead, { p_cycle_id: smallCycle, p_page: 4 });
    assert.equal(small.total, 200);
    assert.equal(small.views.unassigned, 199);
    assert.equal(small.views.pending, 1);
    assert.equal(small.rows.length, 50);
    assert.ok(
      small.rows.every(
        (r) => !r.completed && r.reviewers.length === 1 && r.reviewers[0].id === id('reviewer:3'),
      ),
    );
    assert.equal((await read(reviewer, { p_cycle_id: smallCycle })).total, 0);
  }

  const foreignApp = await read(lead, { p_org_id: OTHER_ORG, p_cycle_id: OTHER_CYCLE });
  assert.equal(foreignApp, null);
  assert.equal(await read(lead, { p_cycle_id: OTHER_CYCLE }), null);
  assert.equal(await read(foreign), null);
  assert.equal(await read(applicant, { p_cycle_id: CYCLE }), null);
  assert.equal(await read(reviewer, { p_application_id: needle.rows[0].id }), null);
  assert.equal(await read(lead, { p_cycle_id: smallCycles[0], p_application_id: target }), null);
  console.log(
    'PASS bounded pages, cycle counts, filters, and cross-page review navigation beyond 1,000 rows',
  );
}
