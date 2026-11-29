import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Sql } from 'postgres';
import { CYCLE, OTHER_CYCLE, OTHER_ORG } from '../scripts/fixtures';
import type { login } from './auth';

type Session = Awaited<ReturnType<typeof login>>;
type Group = { count: number; emails: string[] };
function ok<T>(result: { data: T; error: unknown }): T {
  assert.equal(result.error, null, JSON.stringify(result.error));
  return result.data;
}

export async function testDecisionEmails(
  sql: Sql,
  owner: Session,
  reviewer: Session,
  lead: Session,
  outsider: Session,
  applicant: Session,
) {
  const org = randomUUID();
  const cycle = randomUUID();
  const empty = randomUUID();
  const tag = randomUUID();
  const email = (n: number) =>
    n <= 2
      ? `duplicate-${tag}@example.test`
      : `recipient-${String(n).padStart(4, '0')}-${tag}@example.test`;
  await sql`insert into public.organizations(id,slug,name,description,contact_email) values(${org},${org},'Email exports','Test','test@example.test')`;
  await sql`insert into public.memberships(organization_id,user_id,role,display_name) values
    (${org},${owner.user.id},'owner','Owner'),(${org},${lead.user.id},'lead','Lead'),(${org},${reviewer.user.id},'reviewer','Reviewer')`;
  for (const id of [cycle, empty])
    await sql`insert into public.cycles(id,organization_id,slug,title,state,deadline,eligibility,subteams,form_definition)
      select ${id},${org},${id},'Email cycle','closed',deadline,eligibility,subteams,form_definition from public.cycles where id=${CYCLE}`;
  await sql.begin(async (tx) => {
    await tx`insert into auth.users(instance_id,id,aud,role,email)
      select '00000000-0000-0000-0000-000000000000',gen_random_uuid(),'authenticated','authenticated',${tag}::text || '-' || n || '@example.test' from generate_series(1,1012) n`;
    await tx`insert into public.applications(organization_id,cycle_id,applicant_id,lifecycle,snapshot,submitted_at)
      select ${org},${cycle},u.id,case when n=1008 then 'withdrawn' else 'submitted' end,
        jsonb_build_object('email',case when n=1 then '  DUPLICATE-' || ${tag}::text || '@EXAMPLE.TEST  ' when n=2 then 'duplicate-' || ${tag}::text || '@example.test' else 'recipient-' || lpad(n::text,4,'0') || '-' || ${tag}::text || '@example.test' end,'test_index',n),now()
      from generate_series(1,1012) n join auth.users u on u.email=${tag}::text || '-' || n || '@example.test'`;
    await tx`insert into public.published_decisions(application_id,version,draft_revision,outcome,applicant_message)
      select id,1,1,case when (snapshot->>'test_index')::integer in (1006,1011) then 'waitlisted' when (snapshot->>'test_index')::integer=1010 then 'rejected' else 'accepted' end,'Published message'
      from public.applications where cycle_id=${cycle} and (snapshot->>'test_index')::integer not in (1009,1012)`;
    await tx`insert into public.draft_decisions(application_id,revision,outcome,internal_rationale,applicant_message)
      select id,case when (snapshot->>'test_index')::integer=1007 then 2 else 1 end,'rejected','PRIVATE_RATIONALE','Unpublished correction'
      from public.applications where cycle_id=${cycle} and (snapshot->>'test_index')::integer in (1007,1009)`;
  });
  const outbox = await sql`select id,deduplication_key,kind from public.outbox_events order by id`;
  const group = (
    actor: Session,
    selected: string,
    selectedCycle: string = cycle,
    selectedOrg: string = org,
  ) =>
    actor.client.rpc('export_decision_emails', {
      p_org_id: selectedOrg,
      p_cycle_id: selectedCycle,
      p_outcome: selected,
    });
  const designate = (
    actor: Session,
    enabled: boolean,
    selectedCycle: string = cycle,
    selectedUser = reviewer.user.id,
  ) =>
    actor.client.rpc('set_decision_email_exporter', {
      p_org_id: org,
      p_cycle_id: selectedCycle,
      p_user_id: selectedUser,
      p_enabled: enabled,
    });
  const expectGroup = async (
    actor: Session,
    selected: string,
    expected: string[],
    selectedCycle: string = cycle,
  ) => {
    const data = ok(await group(actor, selected, selectedCycle)) as Group;
    assert.deepEqual(Object.keys(data).sort(), ['count', 'emails']);
    assert.deepEqual(data, { count: expected.length, emails: expected.toSorted() });
  };
  for (const actor of [reviewer, outsider, applicant])
    assert.ok((await group(actor, 'accepted')).error);
  for (const actor of [reviewer, outsider, applicant])
    assert.ok((await designate(actor, true)).error);
  assert.ok((await designate(owner, true, OTHER_CYCLE)).error);
  assert.ok((await designate(owner, true, cycle, lead.user.id)).error);
  ok(await designate(owner, true));
  const accepted = [...new Set(Array.from({ length: 1005 }, (_, i) => email(i + 1))), email(1007)];
  await expectGroup(owner, 'accepted', accepted);
  await expectGroup(lead, 'accepted', accepted);
  await expectGroup(reviewer, 'accepted', accepted);
  await expectGroup(reviewer, 'waitlisted', [email(1006), email(1011)]);
  await expectGroup(reviewer, 'rejected', [email(1010)]);
  assert.ok((await group(reviewer, 'accepted', empty)).error);
  await expectGroup(owner, 'accepted', [], empty);
  ok(await designate(lead, true, empty));
  await expectGroup(reviewer, 'accepted', [], empty);
  ok(await designate(lead, false, empty));
  assert.ok((await group(owner, 'invalid')).error);
  assert.ok((await group(reviewer, 'accepted', OTHER_CYCLE, OTHER_ORG)).error);
  assert.ok((await group(owner, 'accepted', OTHER_CYCLE, org)).error);
  assert.deepEqual(
    ok(await reviewer.client.from('applications').select('*').eq('cycle_id', cycle)),
    [],
  );
  const [privateApp] =
    await sql`select id from public.applications where cycle_id=${cycle} and (snapshot->>'test_index')::integer=1007`;
  assert.deepEqual(
    ok(
      await reviewer.client.from('draft_decisions').select('*').eq('application_id', privateApp.id),
    ),
    [],
  );
  assert.ok((await reviewer.client.rpc('preview_draft_decisions', { p_cycle_id: cycle })).error);
  assert.ok((await reviewer.client.from('published_decisions').select('*')).error);
  assert.ok(
    (
      await reviewer.client
        .from('decision_email_exporters')
        .insert({ organization_id: org, cycle_id: empty, user_id: reviewer.user.id })
    ).error,
  );
  // A draft correction stays in the old group until a new version is published.
  await sql`insert into public.published_decisions(application_id,version,draft_revision,outcome,applicant_message)
    select id,2,2,case when (snapshot->>'test_index')::integer=1006 then 'accepted' else 'rejected' end,'Published correction'
    from public.applications where cycle_id=${cycle} and (snapshot->>'test_index')::integer in (1006,1007)`;
  await expectGroup(reviewer, 'accepted', [
    ...accepted.filter((value) => value !== email(1007)),
    email(1006),
  ]);
  await expectGroup(reviewer, 'waitlisted', [email(1011)]);
  await expectGroup(reviewer, 'rejected', [email(1007), email(1010)]);
  await sql`update public.applications set lifecycle='withdrawn' where cycle_id=${cycle} and (snapshot->>'test_index')::integer=1010`;
  await expectGroup(reviewer, 'rejected', [email(1007)]);
  ok(await designate(lead, false));
  assert.ok((await group(reviewer, 'accepted')).error);
  ok(await designate(lead, true));
  ok(
    await owner.client.rpc('manage_membership', {
      p_organization_id: org,
      p_user_id: reviewer.user.id,
      p_revision: 0,
      p_role: 'reviewer',
      p_active: false,
    }),
  );
  assert.ok((await group(reviewer, 'accepted')).error);
  ok(
    await owner.client.rpc('manage_membership', {
      p_organization_id: org,
      p_user_id: reviewer.user.id,
      p_revision: 1,
      p_role: 'reviewer',
      p_active: true,
    }),
  );
  assert.ok((await group(reviewer, 'accepted')).error);
  ok(await designate(owner, true));
  await expectGroup(reviewer, 'rejected', [email(1007)]);
  assert.deepEqual(
    await sql`select id,deduplication_key,kind from public.outbox_events order by id`,
    outbox,
  );
  console.log(
    'PASS decision email exports: complete deduplicated published groups, corrections, promotion, withdrawal, scope, revocation and no mail',
  );
}
