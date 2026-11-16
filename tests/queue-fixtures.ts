import { randomUUID } from 'node:crypto';
import type { Sql } from 'postgres';
import { CYCLE, ORG, draft, id, questions, subteams } from '../scripts/fixtures';

export async function createQueueCycles(sql: Sql, sizes: number[]) {
  const tag = randomUUID();
  const cycles = sizes.map(() => randomUUID());
  const snapshot = { ...draft(), subteams, form_definition: questions, attachments: [] };
  await sql.begin(async (tx) => {
    await tx`insert into auth.users(instance_id, id, aud, role, email)
      select '00000000-0000-0000-0000-000000000000', gen_random_uuid(),
        'authenticated', 'authenticated', ${tag}::text || '-' || n || '@example.test'
      from generate_series(1, ${Math.max(...sizes)}) n`;
    for (const [i, cycle] of cycles.entries()) {
      const size = sizes[i];
      await tx`insert into public.cycles(id, organization_id, slug, title, state, deadline, eligibility, subteams, form_definition)
        select ${cycle}, organization_id, ${cycle}, 'Queue test cycle', 'closed',
          deadline, eligibility, subteams, form_definition
        from public.cycles where id = ${CYCLE}`;
      await tx`insert into public.cycle_rubrics(cycle_id, definition)
        select ${cycle}, definition from public.cycle_rubrics where cycle_id = ${CYCLE}`;
      await tx`insert into public.applications(organization_id, cycle_id, applicant_id, lifecycle, snapshot, submitted_at)
        select ${ORG}, ${cycle}, u.id, 'submitted',
          ${tx.json(snapshot)}::jsonb || jsonb_build_object(
            'preferred_name', 'Queue Applicant ' || lpad(n::text, 4, '0')
              || case when n >= ${size} - 1 then ' % Needle' else '' end,
            'email', u.email, 'preferences', jsonb_build_array(case when n % 2 = 0 then 'design' else 'build' end)
          ),
          '2030-01-01T00:00:00Z'::timestamptz + ((n - 1) / 2) * interval '1 minute'
        from generate_series(1, ${size}) n
        join auth.users u on u.email = ${tag}::text || '-' || n || '@example.test'`;
      await tx`insert into public.application_workflow(application_id, organization_id, stage)
        select id, organization_id, case when snapshot->>'preferred_name' like '% % Needle'
          and snapshot->'preferences' ? 'design' then 'decision_ready' else 'screening' end
        from public.applications where cycle_id = ${cycle}`;
      if (i === 0) {
        await tx`insert into public.review_assignments(organization_id, application_id, reviewer_id, state, completed_at)
          select organization_id, id, ${id('reviewer:1')},
            case when n = ${size} - 2 then 'revoked' else 'active' end,
            case when n % 2 = 0 then submitted_at end
          from public.applications
          cross join lateral (select split_part(snapshot->>'preferred_name', ' ', 3)::integer as n) numbered
          where cycle_id = ${cycle} and n < ${size}`;
        await tx`insert into public.review_assignments(organization_id, application_id, reviewer_id)
          select organization_id, id, ${id('reviewer:2')}
          from public.applications
          cross join lateral (select split_part(snapshot->>'preferred_name', ' ', 3)::integer as n) numbered
          where cycle_id = ${cycle} and (n % 3 <> 0 or n >= ${size} - 2)`;
        await tx`insert into public.review_assignments(organization_id, application_id, reviewer_id, state)
          select organization_id, id, ${id('reviewer:3')}, 'recused'
          from public.applications where cycle_id = ${cycle} and snapshot->>'preferred_name' like '% % Needle'`;
      } else {
        await tx`insert into public.review_assignments(organization_id, application_id, reviewer_id)
          select organization_id, id, ${id('reviewer:3')} from public.applications where cycle_id = ${cycle}`;
      }
    }
  });
  return cycles;
}
