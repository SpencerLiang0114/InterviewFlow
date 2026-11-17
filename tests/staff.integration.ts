import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { createClient } from '@supabase/supabase-js';
import { login, key, url } from './auth';
import { CYCLE, ORG, OTHER_CYCLE, OTHER_ORG, id, review } from '../scripts/fixtures';
import type { Database, Json } from '../src/lib/database.types';

type Session = Awaited<ReturnType<typeof login>>;
type Client = Session['client'];

function ok<T>(result: { data: T; error: unknown }): NonNullable<T> {
  assert.equal(result.error, null);
  assert.notEqual(result.data, null);
  return result.data!;
}

export async function testStaffManagement(
  sql: ReturnType<typeof postgres>,
  owner: Session,
  reviewer: Session,
  foreign: Session,
) {
  const [backup, lead, applicant] = await Promise.all(
    ['backup', 'lead', 'applicant'].map((role) =>
      login(`staff-${role}-${randomUUID()}@example.test`),
    ),
  );
  await sql`insert into public.memberships(organization_id,user_id,role,display_name,active) values
    (${ORG},${backup.user.id},'reviewer','Backup owner',true),
    (${ORG},${lead.user.id},'reviewer','Recruitment lead',true),
    (${ORG},${applicant.user.id},'reviewer','Former reviewer',false)`;

  const change = (
    client: Client,
    userId: string,
    role: string,
    active: boolean,
    revision = 0,
    org = ORG,
  ) =>
    client.rpc('manage_membership', {
      p_organization_id: org,
      p_user_id: userId,
      p_role: role,
      p_active: active,
      p_revision: revision,
    });
  const directory = (client: Client, org = ORG) =>
    client.from('memberships').select('*').eq('organization_id', org);
  const anon = createClient<Database>(url, key, { auth: { persistSession: false } });
  assert.ok((await directory(anon)).error);
  assert.equal(ok(await directory(foreign.client)).length, 0);
  assert.equal(ok(await directory(applicant.client)).length, 0);
  assert.ok(
    ok(await directory(reviewer.client)).some((member) => member.user_id === owner.user.id),
  );

  for (const client of [anon, reviewer.client, applicant.client, foreign.client]) {
    assert.ok((await change(client, reviewer.user.id, 'owner', true)).error);
  }
  assert.ok((await change(owner.client, foreign.user.id, 'owner', false, 0, OTHER_ORG)).error);
  assert.ok(
    (
      await owner.client
        .from('memberships')
        .update({ active: false })
        .eq('user_id', reviewer.user.id)
    ).error,
  );
  assert.ok((await owner.client.from('memberships').delete().eq('user_id', owner.user.id)).error);

  const promotedLead = ok(await change(owner.client, lead.user.id, 'lead', true));
  assert.equal(promotedLead.role, 'lead');
  for (const result of await Promise.all([
    change(lead.client, lead.user.id, 'owner', true, promotedLead.revision),
    change(lead.client, owner.user.id, 'owner', false),
    change(lead.client, backup.user.id, 'lead', true),
    change(lead.client, backup.user.id, 'owner', true),
    change(lead.client, backup.user.id, 'reviewer', false, 0, OTHER_ORG),
  ]))
    assert.match(result.error!.message, /unavailable/);

  ok(await applicant.client.rpc('start_application', { p_cycle_id: CYCLE }));
  assert.match(
    (await change(lead.client, applicant.user.id, 'reviewer', true)).error!.message,
    /active application/,
  );
  assert.match(
    (await change(owner.client, applicant.user.id, 'lead', false)).error!.message,
    /active application/,
  );
  ok(await reviewer.client.rpc('start_application', { p_cycle_id: OTHER_CYCLE }));
  const elevatedReviewer = ok(await change(owner.client, reviewer.user.id, 'lead', true));
  assert.equal(
    ok(await change(owner.client, reviewer.user.id, 'reviewer', true, elevatedReviewer.revision))
      .role,
    'reviewer',
  );
  console.log(
    'PASS staff directory and mutation role matrix, applicant conflicts, and cross-organization applications',
  );

  assert.match(
    (await change(owner.client, owner.user.id, 'reviewer', true)).error!.message,
    /active owner is required/,
  );
  assert.match(
    (await change(owner.client, owner.user.id, 'owner', false)).error!.message,
    /active owner is required/,
  );
  await assert.rejects(
    sql`delete from public.memberships where organization_id=${ORG} and user_id=${owner.user.id}`,
    /active owner is required/,
  );
  const promotedOwner = ok(await change(owner.client, backup.user.id, 'owner', true));
  const [deactivate, demote] = await Promise.all([
    change(owner.client, owner.user.id, 'owner', false),
    change(backup.client, backup.user.id, 'reviewer', true, promotedOwner.revision),
  ]);
  assert.equal([deactivate, demote].filter((result) => result.error === null).length, 1);
  assert.match((deactivate.error ?? demote.error)!.message, /active owner is required/);
  const survivor = deactivate.error ? owner : backup;
  const steppedDown = ok(deactivate.error ? demote : deactivate);
  assert.equal(
    ok(await directory(survivor.client)).filter(
      (member) => member.active && member.role === 'owner',
    ).length,
    1,
  );
  assert.equal(
    ok(await change(survivor.client, steppedDown.user_id, 'owner', true, steppedDown.revision))
      .role,
    'owner',
  );
  console.log(
    'PASS last-owner protection during concurrent self-deactivation and self-demotion, and recovery by the surviving owner',
  );

  const frozenApp = id('application:1');
  const unfinishedApp = id('application:154');
  const unfinishedAssignment = id('assignment:154:0');
  const newAssignment = randomUUID();
  await sql.begin(async (transaction) => {
    await transaction`insert into public.review_assignments(id,organization_id,application_id,reviewer_id)
      values(${newAssignment},${ORG},${id('application:161')},${reviewer.user.id})`;
    await assert.rejects(
      sql`select id from public.organizations where id=${ORG} for update nowait`,
      {
        code: '55P03',
      },
    );
  });
  const gate = () =>
    owner.client.from('application_workflow').select('*').eq('application_id', frozenApp).single();
  const evidence = () =>
    owner.client.from('reviews').select('*').eq('application_id', frozenApp).order('id');
  const oldGate = ok(await gate());
  const oldEvidence = ok(await evidence());
  assert.equal(oldGate.contributing_review_ids.length, 2);
  assert.ok(oldEvidence.some((item) => item.reviewer_id === reviewer.user.id));
  assert.equal(
    ok(await reviewer.client.from('applications').select('id').eq('id', unfinishedApp)).length,
    1,
  );

  const member = ok(await directory(lead.client).eq('user_id', reviewer.user.id).single());
  const deactivated = ok(
    await change(lead.client, reviewer.user.id, 'reviewer', false, member.revision),
  );
  assert.equal(deactivated.active, false);
  assert.equal(ok(await directory(reviewer.client)).length, 0);
  assert.equal(
    ok(await reviewer.client.from('applications').select('id').eq('id', unfinishedApp)).length,
    0,
  );
  assert.equal(
    ok(await reviewer.client.from('reviews').select('id').eq('application_id', frozenApp)).length,
    0,
  );
  assert.match(
    (
      await reviewer.client.rpc('save_review', {
        p_assignment_id: unfinishedAssignment,
        p_revision: 0,
        p_content: review() as Json,
        p_submit: true,
      })
    ).error!.message,
    /Assignment unavailable/,
  );
  const assignments = ok(
    await owner.client
      .from('review_assignments')
      .select('*')
      .eq('organization_id', ORG)
      .eq('reviewer_id', reviewer.user.id),
  );
  assert.ok(!assignments.some((assignment) => assignment.state === 'active'));
  assert.ok(
    assignments.some(
      (assignment) => assignment.id === newAssignment && assignment.state === 'revoked',
    ),
  );
  assert.ok(
    assignments.some(
      (assignment) =>
        assignment.id === unfinishedAssignment &&
        assignment.state === 'revoked' &&
        !assignment.completed_at,
    ),
  );
  assert.deepEqual(ok(await gate()), oldGate);
  assert.deepEqual(ok(await evidence()), oldEvidence);
  assert.match(
    (await change(lead.client, reviewer.user.id, 'reviewer', true, member.revision)).error!.message,
    /Revision conflict/,
  );
  assert.equal(
    ok(await change(lead.client, reviewer.user.id, 'reviewer', true, deactivated.revision)).active,
    true,
  );
  assert.equal(
    ok(await reviewer.client.from('applications').select('id').eq('id', unfinishedApp)).length,
    0,
  );

  const audits = (client: Client) =>
    client
      .from('audit_events')
      .select('event,actor_id,details')
      .eq('organization_id', ORG)
      .eq('actor_id', lead.user.id)
      .is('application_id', null)
      .order('id');
  assert.deepEqual(ok(await audits(lead.client)), [
    {
      event: 'Membership deactivated',
      actor_id: lead.user.id,
      details: {
        user_id: reviewer.user.id,
        before: { role: 'reviewer', active: true },
        after: { role: 'reviewer', active: false },
      },
    },
    {
      event: 'Membership reactivated',
      actor_id: lead.user.id,
      details: {
        user_id: reviewer.user.id,
        before: { role: 'reviewer', active: false },
        after: { role: 'reviewer', active: true },
      },
    },
  ]);
  assert.equal(ok(await audits(reviewer.client)).length, 0);
  assert.equal(ok(await audits(foreign.client)).length, 0);
  const activity = (client: Client) => client.rpc('activity_timeline', { p_org_id: ORG });
  const organizationEvents = ok(await activity(lead.client));
  for (const [event, version] of [
    ['Membership deactivated', deactivated.revision],
    ['Membership reactivated', deactivated.revision + 1],
  ] as const) {
    const row = organizationEvents.find(
      (item) => item.event === event && item.entity_id === reviewer.user.id,
    );
    assert.equal(row?.entity_type, 'Membership');
    assert.equal(row.entity_version, version);
    assert.ok(row.actor);
  }
  assert.ok(organizationEvents.some(({ entity_type }) => entity_type === 'Cycle'));
  assert.ok(organizationEvents.every(({ entity_type }) => entity_type !== 'Application'));
  assert.ok(!JSON.stringify(organizationEvents).includes('form_definition'));
  assert.deepEqual(ok(await activity(reviewer.client)), []);
  assert.deepEqual(ok(await activity(foreign.client)), []);
  console.log(
    'PASS live revocation, preserved completed evidence and gate, reactivation, revision conflicts, and audit privacy',
  );
}
