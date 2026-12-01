import assert from 'node:assert/strict';
import postgres from 'postgres';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { login, localOnly, url, key } from './auth';
import { ORG, OTHER_ORG, questions, subteams, rubric, draft, review } from '../scripts/fixtures';
import type { Database, Json } from '../src/lib/database.types';
function ok<T>(r: { data: T; error: unknown }): NonNullable<T> {
  assert.equal(r.error, null);
  assert.notEqual(r.data, null);
  return r.data!;
}
type Session = Awaited<ReturnType<typeof login>>;
export async function testCycleManagement(
  lead: Session,
  foreign: Session,
  reviewer: Session,
  applicant: Session,
) {
  localOnly();
  const sql = postgres(process.env.DATABASE_URL!, { max: 6 });
  try {
    const anon = createClient<Database>(url, key);
    const data = {
      slug: `cycle-${randomUUID()}`,
      title: 'New recruitment',
      eligibility: 'All students',
      deadline: new Date(Date.now() + 86400000 * 30).toISOString(),
      timezone: 'America/New_York',
      subteams,
    };
    const args = { p_organization_id: ORG, p_id: null!, p_revision: 0, p_data: data };
    const publish = (id: string, revision: number, client = lead.client) =>
      client.rpc('publish_cycle', { p_id: id, p_revision: revision });
    for (const client of [foreign.client, reviewer.client, applicant.client, anon]) {
      assert.ok((await client.rpc('save_cycle', args)).error);
      assert.ok(
        (
          await client.rpc('save_organization_profile', {
            p_id: ORG,
            p_revision: 0,
            p_description: 'Blocked',
            p_contact_email: 'test@example.test',
          })
        ).error,
      );
    }
    const c = ok(await lead.client.rpc('save_cycle', args));
    for (const client of [foreign.client, reviewer.client, applicant.client, anon]) {
      assert.ok((await publish(c.id, 0, client)).error);
    }
    assert.match((await publish(c.id, 0)).error!.message, /Complete at least one question/);
    await assert.rejects(sql`update public.cycles set state='open' where id=${c.id}`, /Complete/);
    for (const client of [foreign.client, reviewer.client, applicant.client, anon]) {
      assert.equal(ok(await client.from('cycles').select('*').eq('id', c.id)).length, 0);
      assert.equal(
        ok(
          await client
            .from('audit_events')
            .select('*')
            .eq('cycle_id', c.id)
            .then((r) => (client === anon && r.error ? { data: [], error: null } : r)),
        ).length,
        0,
      );
    }
    assert.deepEqual(
      ok(await reviewer.client.from('cycle_rubrics').select('definition').eq('cycle_id', c.id)),
      [],
    );
    assert.ok((await lead.client.from('cycles').update({ title: 'Bypass' }).eq('id', c.id)).error);
    assert.ok(
      (await lead.client.from('organizations').update({ description: 'Bypass' }).eq('id', ORG))
        .error,
    );
    assert.match((await lead.client.rpc('save_cycle', args)).error!.message, /unique cycle slug/);
    ok(await foreign.client.rpc('save_cycle', { ...args, p_organization_id: OTHER_ORG }));
    assert.ok(
      (
        await foreign.client.rpc('save_cycle', {
          ...args,
          p_id: c.id,
          p_organization_id: OTHER_ORG,
        })
      ).error,
    );
    assert.ok((await reviewer.client.rpc('save_cycle', { ...args, p_id: c.id })).error);
    console.log(
      'PASS draft privacy, role/tenant boundaries, direct writes and scoped slug uniqueness',
    );

    for (const patch of [
      { timezone: 'Not/AZone' },
      { deadline: 'yesterday' },
      { deadline: '2020-01-01T00:00:00Z' },
      { deadline: '2027-02-01T12:00:00' },
      { slug: '../bad' },
      { title: ' ' },
      { eligibility: null },
      { subteams: [] },
      { subteams: [subteams[0], subteams[0]] },
      { subteams: [{ id: null, name: 'Team', description: '' }] },
      { required_review_count: 1 },
    ])
      assert.ok(
        (
          await lead.client.rpc('save_cycle', {
            ...args,
            p_id: c.id,
            p_data: { ...data, ...patch } as Json,
          })
        ).error,
        JSON.stringify(patch),
      );
    const results = await Promise.all(
      ['First edit', 'Second edit'].map((title) =>
        lead.client.rpc('save_cycle', { ...args, p_id: c.id, p_data: { ...data, title } }),
      ),
    );
    assert.equal(results.filter((r) => !r.error).length, 1);
    assert.match(results.find((r) => r.error)!.error!.message, /Revision conflict/);
    assert.equal(
      ok(await lead.client.from('cycles').select('*').eq('id', c.id).single()).revision,
      1,
    );
    const profile = ok(await lead.client.from('organizations').select('*').eq('id', ORG).single());
    const profileArgs = {
      p_id: ORG,
      p_revision: profile.revision,
      p_description: profile.description,
      p_contact_email: profile.contact_email,
    };
    ok(await lead.client.rpc('save_organization_profile', profileArgs));
    assert.match(
      (await lead.client.rpc('save_organization_profile', profileArgs)).error!.message,
      /Revision conflict/,
    );
    assert.ok(
      (
        await lead.client.rpc('save_organization_profile', {
          ...profileArgs,
          p_revision: profile.revision + 1,
          p_contact_email: 'bad',
        })
      ).error,
    );
    const teamLead = await login(`team-lead-${randomUUID()}@example.test`);
    await sql`insert into public.memberships(organization_id,user_id,role,display_name) values(${ORG},${teamLead.user.id},'lead','Cycle lead')`;
    const leadDraft = ok(
      await teamLead.client.rpc('save_cycle', {
        ...args,
        p_data: { ...data, slug: `lead-${randomUUID()}` },
      }),
    );
    await sql`update public.memberships set active=false where organization_id=${ORG} and user_id=${teamLead.user.id}`;
    assert.ok((await teamLead.client.rpc('save_cycle', { ...args, p_id: leadDraft.id })).error);
    console.log('PASS metadata validation, concurrent draft conflicts and profile revision checks');

    let current = ok(await lead.client.from('cycles').select('*').eq('id', c.id).single());
    const configuration = { ...data, form_definition: questions, rubric };
    const save = (patch: Record<string, unknown>) =>
      lead.client.rpc('save_cycle', {
        ...args,
        p_id: c.id,
        p_revision: current.revision,
        p_data: { ...configuration, ...patch } as Json,
      });
    for (const patch of [
      { form_definition: [{ ...questions[0], id: 'bad.id' }] },
      { form_definition: [{ ...questions[0], id: 'prototype' }] },
      { form_definition: [questions[0], questions[0]] },
      { form_definition: [{ ...questions[0], limit: 1.5 }] },
      { form_definition: [{ ...questions[0], type: 'number' }] },
      { form_definition: [{ ...questions[0], type: 'single_select', options: ['A', 'A'] }] },
      { form_definition: [{ ...questions[0], type: 'multi_select', options: ['A', 2] }] },
      { rubric: [rubric[0], rubric[0]] },
      { rubric: [{ ...rubric[0], levels: [] }] },
      { rubric: [{ ...rubric[0], levels: [rubric[0].levels[1], ...rubric[0].levels.slice(1)] }] },
      {
        rubric: [
          {
            ...rubric[0],
            levels: [{ ...rubric[0].levels[0], value: '5' }, ...rubric[0].levels.slice(1)],
          },
        ],
      },
    ])
      assert.ok((await save(patch)).error, JSON.stringify(patch));

    current = ok(await save({ rubric: [] }));
    assert.match((await publish(c.id, current.revision)).error!.message, /Complete/);
    current = ok(await save({}));
    assert.match((await publish(c.id, current.revision - 1)).error!.message, /Revision conflict/);
    await sql`update public.cycles set deadline=now()-interval '1 second' where id=${c.id}`;
    assert.match((await publish(c.id, current.revision)).error!.message, /future time/);
    await sql`update public.cycles set deadline=${current.deadline} where id=${c.id}`;
    await sql`update public.cycle_rubrics set definition='[{}]' where cycle_id=${c.id}`;
    assert.match((await publish(c.id, current.revision)).error!.message, /Invalid rubric/);
    await sql`update public.cycles set subteams='[]' where id=${c.id}`;
    assert.match((await publish(c.id, current.revision)).error!.message, /Invalid subteams/);
    assert.equal(ok(await anon.from('cycles').select('*').eq('id', c.id)).length, 0);
    current = ok(await save({}));

    const transition = (state: string, deadline = current.deadline, revision = current.revision) =>
      lead.client.rpc('manage_cycle', {
        p_id: c.id,
        p_revision: revision,
        p_state: state,
        p_deadline: deadline,
      });
    assert.ok((await transition('open')).error);
    const published = await Promise.all([
      publish(c.id, current.revision),
      publish(c.id, current.revision),
    ]);
    assert.equal(published.filter((result) => !result.error).length, 1);
    current = ok(published.find((result) => !result.error)!);
    assert.deepEqual(
      ok(await anon.from('cycles').select('state,form_definition').eq('id', c.id).single()),
      { state: 'open', form_definition: questions },
    );
    assert.ok((await anon.from('cycle_rubrics').select('*').eq('cycle_id', c.id)).error);
    console.log(
      'PASS publication validates saved definitions, roles, revision, deadline and visibility atomically',
    );
    current = ok(
      await transition('open', new Date(Date.parse(current.deadline) + 86400000).toISOString()),
    );
    assert.ok((await transition('open', data.deadline)).error);
    assert.ok((await transition('archived')).error);
    assert.ok(
      (await lead.client.rpc('save_cycle', { ...args, p_id: c.id, p_revision: current.revision }))
        .error,
    );
    for (const client of [foreign.client, reviewer.client, applicant.client, anon])
      assert.ok(
        (
          await client.rpc('manage_cycle', {
            p_id: c.id,
            p_revision: current.revision,
            p_state: 'closed',
            p_deadline: current.deadline,
          })
        ).error,
      );
    for (const update of [
      sql`update public.cycles set subteams='[]' where id=${c.id}`,
      sql`update public.cycles set form_definition='[]' where id=${c.id}`,
      sql`update public.cycles set required_review_count=1 where id=${c.id}`,
      sql`update public.cycle_rubrics set definition='[{}]' where cycle_id=${c.id}`,
      sql`delete from public.cycle_rubrics where cycle_id=${c.id}`,
    ])
      await assert.rejects(update);
    const application = ok(await applicant.client.rpc('start_application', { p_cycle_id: c.id }));
    current = ok(await transition('closed'));
    const closedAt = current.closed_at;
    assert.ok(closedAt && Number.isFinite(Date.parse(closedAt)));
    assert.ok(
      (await applicant.client.rpc('submit_application', { p_id: application, p_revision: 0 }))
        .error,
    );
    assert.ok((await transition('open')).error);
    assert.match(
      (await transition('archived', current.deadline, current.revision - 1)).error!.message,
      /Revision conflict/,
    );
    current = ok(await transition('archived'));
    assert.equal(current.closed_at, closedAt);
    assert.ok((await transition('closed')).error);
    assert.ok(
      (
        await transition(
          'archived',
          new Date(Date.parse(current.deadline) + 86400000).toISOString(),
        )
      ).error,
    );
    const lateApplicant = await login(`late-${randomUUID()}@example.test`);
    assert.ok((await lateApplicant.client.rpc('start_application', { p_cycle_id: c.id })).error);
    const audit = ok(await lead.client.from('audit_events').select('*').eq('cycle_id', c.id));
    assert.ok(audit.length >= 6);
    assert.ok(
      audit.some(
        (e) =>
          e.actor_id === lead.user.id &&
          (e.details as { after: { state: string } }).after.state === 'archived',
      ),
    );
    console.log(
      'PASS published freeze, deadline extension, close/archive transitions and audit trail',
    );

    const configuredQuestions = [
      { ...questions[0], id: 'short', type: 'short_text', limit: 4 },
      ...questions,
      { ...questions[0], id: 'single', type: 'single_select', options: ['Build', 'Research'] },
      { ...questions[0], id: 'multi', type: 'multi_select', options: ['Build', 'Research'] },
    ];
    const continuityDraft = ok(
      await lead.client.rpc('save_cycle', {
        ...args,
        p_data: {
          ...configuration,
          form_definition: configuredQuestions,
          slug: `continuity-${randomUUID()}`,
        },
      }),
    );
    await sql`update public.cycles set form_definition=jsonb_set(form_definition,'{0,limit}','4.0') where id=${continuityDraft.id}`;
    const continuity = ok(await publish(continuityDraft.id, continuityDraft.revision));
    const app = ok(await applicant.client.rpc('start_application', { p_cycle_id: continuity.id }));
    const applicationData = draft(17);
    Object.assign(applicationData.answers, {
      short: '🧪🧪',
      single: 'Research',
      multi: ['Build'],
      link: 'https://example.test/project',
    });
    const saveApplication = (patch: Record<string, unknown> = {}, revision = 0) =>
      applicant.client.rpc('save_application', {
        p_id: app,
        p_revision: revision,
        p_data: { ...applicationData, answers: { ...applicationData.answers, ...patch } } as Json,
      });
    for (const patch of [
      { short: ['Text'] },
      { short: '🧪🧪a' },
      { single: 'Unknown' },
      { multi: 'Build' },
      { multi: ['Build', 'Build'] },
      { multi: ['Unknown'] },
      { multi: [1] },
      { unknown: 'Text' },
    ])
      assert.ok((await saveApplication(patch)).error, JSON.stringify(patch));
    let revision = 0;
    for (const patch of [{ short: '\t' }, { multi: [] }, { link: 'https:///page' }]) {
      revision = ok(await saveApplication(patch, revision)).revision;
      assert.ok(
        (await applicant.client.rpc('submit_application', { p_id: app, p_revision: revision }))
          .error,
      );
    }
    const saved = ok(await saveApplication({}, revision));
    const submitted = ok(
      await applicant.client.rpc('submit_application', { p_id: app, p_revision: saved.revision }),
    );
    const laterDraft = ok(
      await lead.client.rpc('save_cycle', {
        ...args,
        p_data: {
          ...configuration,
          slug: `later-${randomUUID()}`,
          form_definition: configuredQuestions,
        },
      }),
    );
    ok(
      await lead.client.rpc('save_cycle', {
        ...args,
        p_id: laterDraft.id,
        p_revision: laterDraft.revision,
        p_data: {
          ...configuration,
          slug: laterDraft.slug,
          form_definition: [questions[0]],
          rubric: [rubric[0]],
        },
      }),
    );
    assert.deepEqual(
      ok(
        await lead.client.from('cycles').select('form_definition').eq('id', continuity.id).single(),
      ).form_definition,
      configuredQuestions,
    );
    assert.deepEqual(
      ok(
        await lead.client
          .from('cycle_rubrics')
          .select('definition')
          .eq('cycle_id', continuity.id)
          .single(),
      ).definition,
      rubric,
    );
    assert.deepEqual(
      (submitted.snapshot as { form_definition: unknown }).form_definition,
      configuredQuestions,
    );
    const assignment = randomUUID();
    await sql`insert into public.review_assignments(id,organization_id,application_id,reviewer_id) values(${assignment},${ORG},${app},${reviewer.user.id})`;
    ok(
      await reviewer.client.rpc('save_review', {
        p_assignment_id: assignment,
        p_revision: 0,
        p_content: review() as Json,
      }),
    );
    const closed = ok(
      await lead.client.rpc('manage_cycle', {
        p_id: continuity.id,
        p_revision: continuity.revision,
        p_state: 'closed',
        p_deadline: continuity.deadline,
      }),
    );
    ok(
      await lead.client.rpc('manage_cycle', {
        p_id: continuity.id,
        p_revision: closed.revision,
        p_state: 'archived',
        p_deadline: closed.deadline,
      }),
    );
    ok(
      await reviewer.client.rpc('save_review', {
        p_assignment_id: assignment,
        p_revision: 1,
        p_content: review() as Json,
        p_submit: true,
      }),
    );
    assert.deepEqual(
      ok(await applicant.client.from('applications').select('snapshot').eq('id', app).single())
        .snapshot,
      submitted.snapshot,
    );
    console.log(
      'PASS archived cycles retain immutable submissions and ongoing independent reviews',
    );
  } finally {
    await sql.end();
  }
}
