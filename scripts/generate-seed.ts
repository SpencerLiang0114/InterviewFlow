import { writeFileSync } from 'node:fs';
import {
  id,
  ORG,
  OTHER_ORG,
  CYCLE,
  SPRING_CYCLE,
  OTHER_CYCLE,
  subteams,
  questions,
  rubric,
  draft,
  review,
  reviewerNames,
} from './fixtures';
const header =
  '-- Deterministic fictional fixtures. Regenerate with pnpm exec tsx scripts/generate-seed.ts.';
const sql = [header];
const q = (v: unknown) =>
  `'${(typeof v === 'string' ? v : JSON.stringify(v)).replaceAll("'", "''")}'`;
function user(key: string, email: string, statements = sql) {
  const uid = id(key);
  statements.push(
    `insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change) values('00000000-0000-0000-0000-000000000000',${q(uid)},'authenticated','authenticated',${q(email)},'',now(),'{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','');`,
  );
  statements.push(
    `insert into auth.identities(id,user_id,provider_id,identity_data,provider,created_at,updated_at) values(${q(id(`identity:${key}`))},${q(uid)},${q(uid)},${q({ sub: uid, email, email_verified: true })},'email',now(),now());`,
  );
  statements.push(`insert into public.profiles(id) values(${q(uid)});`);
  return uid;
}
function cycle(org: string, cycleId: string, slug: string, title: string, days: number) {
  return [
    `insert into public.cycles(id,organization_id,slug,title,state,deadline,eligibility,subteams,form_definition) values(${q(cycleId)},${q(org)},${q(slug)},${q(title)},'open',now()+interval '${days} days','Open to Cornell students from any major or year. No prior internship or project-team experience is required.',${q(subteams)},${q(questions)});`,
    `insert into public.cycle_rubrics values(${q(cycleId)},${q(rubric)});`,
  ];
}
sql.push(
  `insert into public.organizations values(${q(ORG)},'fieldwork','Fieldwork Collective','A fictional student team making everyday campus life a little more thoughtful. We research real needs, build small tools, and learn together.','hello@fieldwork.example.test');`,
  ...cycle(ORG, CYCLE, 'fall-2026', 'Fall 2026 recruitment', 90),
  ...cycle(ORG, SPRING_CYCLE, 'spring-2027', 'Spring 2027 recruitment', 120),
);
const owner = user('owner', 'lead@example.test');
sql.push(
  `insert into public.memberships values(${q(ORG)},${q(owner)},'owner','Ellis Morgan',true);`,
);
for (let n = 1; n <= 8; n++) {
  const uid = user(`reviewer:${n}`, `reviewer${n}@example.test`);
  sql.push(
    `insert into public.memberships values(${q(ORG)},${q(uid)},'reviewer',${q(reviewerNames[n - 1])},true);`,
  );
}
for (let n = 1; n <= 200; n++) {
  const uid = user(`applicant:${n}`, `applicant${n}@example.test`);
  const app = id(`application:${n}`);
  const d = draft(n);
  const isDraft = n > 190;
  const state = n > 185 && n <= 190 ? 'withdrawn' : isDraft ? 'draft' : 'submitted';
  sql.push(
    `insert into public.applications(id,organization_id,cycle_id,applicant_id,lifecycle,draft,revision,snapshot,submitted_at) values(${q(app)},${q(ORG)},${q(CYCLE)},${q(uid)},${q(state)},${q(d)},1,${isDraft ? 'null' : q({ ...d, email: `applicant${n}@example.test`, form_definition: questions, subteams, attachments: [] })},${isDraft ? 'null' : `'2026-11-01T12:00:00Z'::timestamptz + interval '${n} minutes'`});`,
  );
  if (isDraft) continue;
  sql.push(
    `insert into public.application_workflow(application_id,organization_id) values(${q(app)},${q(ORG)});`,
  );
  if (state === 'withdrawn' || n > 160) continue;
  const reviewIds: string[] = [];
  const assignmentIds: string[] = [];
  for (let k = 0; k < 2; k++) {
    const rn = ((n - 1 + k) % 8) + 1;
    const aid = id(`assignment:${n}:${k}`);
    const rid = id(`review:${n}:${k}`);
    const complete = n <= 60 || (n <= 110 && k === 0);
    sql.push(
      `insert into public.review_assignments(id,organization_id,application_id,reviewer_id,state,completed_at) values(${q(aid)},${q(ORG)},${q(app)},${q(id(`reviewer:${rn}`))},${q(n === 160 && k === 1 ? 'recused' : 'active')},${complete ? 'now()' : 'null'});`,
    );
    if (complete) {
      sql.push(
        `insert into public.reviews(id,assignment_id,application_id,organization_id,reviewer_id,status,content,revision,author_name,submitted_at) values(${q(rid)},${q(aid)},${q(app)},${q(ORG)},${q(id(`reviewer:${rn}`))},'submitted',${q(review(n, k === 1 && n % 3 === 0 ? 'discuss' : 'advance'))},1,${q(reviewerNames[rn - 1])},now());`,
      );
      reviewIds.push(rid);
      assignmentIds.push(aid);
    }
  }
  if (reviewIds.length === 2)
    sql.push(
      `update public.application_workflow set stage='deliberation',discussion_unlocked_at=now(),contributing_assignment_ids=array[${assignmentIds.map(q)}]::uuid[],contributing_review_ids=array[${reviewIds.map(q)}]::uuid[] where application_id=${q(app)};`,
    );
}
const waitlisted = id('application:58');
sql.push(
  `do $$
begin
  perform set_config('request.jwt.claim.sub', ${q(owner)}, true);
  perform public.waive_interview(${q(waitlisted)});
  perform public.save_draft_decision(${q(waitlisted)}, 0, 'waitlisted',
    'Revisit when a Build spot opens.', 'We have added you to the waitlist.');
  perform public.publish_decisions(${q(CYCLE)}, ${q([
    { application_id: waitlisted, revision: 1, published_version: 0 },
  ])}::jsonb);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;`,
  `insert into public.draft_decisions(application_id,revision,outcome,internal_rationale,applicant_message)
    values(${q(id('application:186'))},1,'waitlisted','Draft saved before withdrawal','We have added you to the waitlist.');`,
);
writeFileSync('supabase/seed.sql', sql.join('\n') + '\n');

const testSql = [
  header,
  '-- Load after seed.sql for tests that exercise cross-team access.',
  `insert into public.organizations values(${q(OTHER_ORG)},'lantern','Lantern Lab','A second fictional organization for isolation testing.','hello@lantern.example.test');`,
  ...cycle(OTHER_ORG, OTHER_CYCLE, 'fall-2026', 'Fall 2026 recruitment', 90),
];
const other = user('other-owner', 'other-lead@example.test', testSql);
const foreignUser = user('other-applicant', 'other-applicant@example.test', testSql);
const d = draft(5);
testSql.push(
  `insert into public.memberships values(${q(OTHER_ORG)},${q(other)},'owner','Harper Lane',true);`,
  `insert into public.memberships values(${q(OTHER_ORG)},${q(id('applicant:1'))},'reviewer','Maya Chen',true);`,
  `insert into public.applications(id,organization_id,cycle_id,applicant_id,lifecycle,draft,snapshot,submitted_at) values(${q(id('other-application'))},${q(OTHER_ORG)},${q(OTHER_CYCLE)},${q(foreignUser)},'submitted',${q(d)},${q({ ...d, email: 'other-applicant@example.test', form_definition: questions, subteams, attachments: [] })},now());`,
  `insert into public.application_workflow(application_id,organization_id) values(${q(id('other-application'))},${q(OTHER_ORG)});`,
);
writeFileSync('supabase/test-seed.sql', testSql.join('\n') + '\n');
console.log('Generated the Fieldwork demo and the additional cross-team test fixtures.');
