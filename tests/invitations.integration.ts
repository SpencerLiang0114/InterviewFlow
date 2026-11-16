import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { createClient } from '@supabase/supabase-js';
import { CYCLE, ORG, OTHER_ORG } from '../scripts/fixtures';
import type { Database } from '../src/lib/database.types';
import { key, login, url } from './auth';

type Client = Awaited<ReturnType<typeof login>>['client'];

function ok<T>(result: { data: T; error: unknown }): NonNullable<T> {
  assert.equal(result.error, null);
  assert.notEqual(result.data, null);
  return result.data!;
}

export async function testStaffInvitations(
  sql: ReturnType<typeof postgres>,
  owner: Client,
  reviewer: Client,
  foreign: Client,
) {
  const email = `invitee-${randomUUID()}@example.test`;
  const applicantEmail = `invite-applicant-${randomUUID()}@example.test`;
  const [invitee, applicant, lead] = await Promise.all([
    login(email),
    login(applicantEmail),
    login(`invite-lead-${randomUUID()}@example.test`),
  ]);
  await sql`insert into public.memberships(organization_id,user_id,role,display_name)
    values(${ORG},${lead.user.id},'lead','Invitation lead')`;

  const anon = createClient<Database>(url, key, { auth: { persistSession: false } });
  const create = (client: Client, address = email, role = 'reviewer', org = ORG) =>
    client
      .rpc('create_staff_invitation', { p_organization_id: org, p_email: address, p_role: role })
      .single();
  const accept = (client: Client, id: string, token: string) =>
    client.rpc('accept_staff_invitation', { p_invitation_id: id, p_token: token });
  const revoke = (client: Client, id: string, org = ORG) =>
    client.rpc('revoke_staff_invitation', { p_organization_id: org, p_invitation_id: id });
  const list = (client: Client, org = ORG) =>
    client
      .from('staff_invitations')
      .select('id,email,role,expires_at,accepted_at,revoked_at')
      .eq('organization_id', org);

  assert.ok((await create(anon)).error);
  assert.match((await create(reviewer)).error!.message, /unavailable/);
  assert.match((await create(foreign)).error!.message, /unavailable/);
  assert.match((await create(lead.client, email, 'lead')).error!.message, /only invite reviewers/);
  assert.match((await create(lead.client, email, 'owner')).error!.message, /only invite reviewers/);
  const attempts = await Promise.all([
    create(lead.client, ` ${email.toUpperCase()} `),
    create(lead.client),
  ]);
  const [success] = attempts.filter(({ error }) => !error);
  assert.equal(attempts.filter(({ error }) => !error).length, 1);
  assert.match(attempts.find(({ error }) => error)!.error!.message, /pending invitation/);
  const { invitation_id: invitation, token } = ok(success);
  assert.match(token, /^[0-9a-f]{64}$/);
  const [stored] =
    await sql`select encode(token_hash,'hex') as hash from public.staff_invitations where id=${invitation}`;
  assert.equal(stored.hash, createHash('sha256').update(token).digest('hex'));
  assert.deepEqual(
    await sql`select deduplication_key,kind,application_id,invitation_id from public.outbox_events
      where invitation_id=${invitation}`.then((rows) => rows.map((row) => ({ ...row }))),
    [
      {
        deduplication_key: `staff_invitation:${invitation}`,
        kind: 'staff_invitation',
        application_id: null,
        invitation_id: invitation,
      },
    ],
  );
  assert.equal(ok(await list(lead.client)).find((row) => row.id === invitation)?.email, email);
  assert.equal(ok(await list(reviewer)).length, 0);
  assert.equal(ok(await list(foreign)).length, 0);
  assert.ok((await list(anon)).error);
  assert.ok((await owner.from('staff_invitations').select('token_hash')).error);
  assert.ok(
    (await owner.from('staff_invitations').update({ email: applicantEmail }).eq('id', invitation))
      .error,
  );
  assert.ok((await owner.from('outbox_events').select('id')).error);
  assert.match((await revoke(foreign, invitation, OTHER_ORG)).error!.message, /unavailable/);
  console.log(
    'PASS invitation role grants, tenant isolation, hash-only storage, and one private email intent',
  );

  const other = ok(await create(foreign, email, 'lead', OTHER_ORG));
  assert.match(
    (await accept(invitee.client, other.invitation_id, token)).error!.message,
    /invalid/,
  );
  assert.match((await accept(invitee.client, invitation, stored.hash)).error!.message, /invalid/);
  assert.match(
    (await accept(applicant.client, invitation, token)).error!.message,
    /different email/,
  );
  assert.ok((await accept(anon, invitation, token)).error);
  const [verified] =
    await sql`update auth.users set email_confirmed_at=null where id=${invitee.user.id}
    returning id`;
  assert.equal(verified.id, invitee.user.id);
  assert.match((await accept(invitee.client, invitation, token)).error!.message, /verified email/);
  await sql`update auth.users set email_confirmed_at=now() where id=${invitee.user.id}`;

  const accepted = await Promise.all([
    accept(invitee.client, invitation, token),
    accept(invitee.client, invitation, token),
  ]);
  assert.equal(accepted.filter(({ data }) => data === ORG).length, 1);
  assert.match(accepted.find(({ error }) => error)!.error!.message, /already been accepted/);
  assert.match(
    (await accept(invitee.client, invitation, token)).error!.message,
    /already been accepted/,
  );
  assert.match((await revoke(lead.client, invitation)).error!.message, /Only pending/);
  assert.equal(ok(await accept(invitee.client, other.invitation_id, other.token)), OTHER_ORG);
  const memberships = ok(
    await invitee.client
      .from('memberships')
      .select('organization_id,role,active')
      .eq('user_id', invitee.user.id),
  );
  assert.deepEqual(
    new Map(memberships.map((member) => [member.organization_id, [member.role, member.active]])),
    new Map([
      [ORG, ['reviewer', true]],
      [OTHER_ORG, ['lead', true]],
    ]),
  );
  assert.match((await create(owner)).error!.message, /already has a membership/);
  console.log('PASS verified intended email, token binding, and concurrent single-use acceptance');

  const expired = ok(await create(owner, applicantEmail, 'owner'));
  assert.match((await revoke(lead.client, expired.invitation_id)).error!.message, /unavailable/);
  await sql`update public.staff_invitations set expires_at=now()-interval '1 second' where id=${expired.invitation_id}`;
  assert.match(
    (await accept(applicant.client, expired.invitation_id, expired.token)).error!.message,
    /expired/,
  );
  const revoked = ok(await create(lead.client, applicantEmail));
  assert.equal((await revoke(lead.client, revoked.invitation_id)).error, null);
  assert.equal((await revoke(lead.client, revoked.invitation_id)).error, null);
  assert.match(
    (await accept(applicant.client, revoked.invitation_id, revoked.token)).error!.message,
    /revoked/,
  );
  const blocked = ok(await create(owner, applicantEmail));
  ok(await applicant.client.rpc('start_application', { p_cycle_id: CYCLE }));
  assert.match(
    (await accept(applicant.client, blocked.invitation_id, blocked.token)).error!.message,
    /active application/,
  );
  assert.deepEqual(
    ok(
      await applicant.client
        .from('memberships')
        .select('organization_id')
        .eq('organization_id', ORG)
        .eq('user_id', applicant.user.id),
    ),
    [],
  );
  const state = ok(await list(owner));
  assert.ok(state.find((row) => row.id === invitation)?.accepted_at);
  assert.ok(state.find((row) => row.id === revoked.invitation_id)?.revoked_at);
  assert.ok(
    Date.parse(state.find((row) => row.id === expired.invitation_id)!.expires_at) < Date.now(),
  );
  assert.equal(state.find((row) => row.id === blocked.invitation_id)?.accepted_at, null);
  console.log('PASS expiration, revocation, and atomic applicant/staff conflict checks');
}
