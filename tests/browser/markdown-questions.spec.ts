import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import postgres from 'postgres';
import { rubric, subteams } from '../../scripts/fixtures';
import { inboxCode, localOnly } from '../auth';

async function signIn(page: Page, email: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email address').fill(email);
  const since = Date.now();
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByLabel('Six-digit code')).toBeVisible();
  await page.getByLabel('Six-digit code').fill(await inboxCode(email, since));
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page).toHaveURL('/dashboard');
}

test('Markdown questions retain their settings, applicants’ answers and spoken prompt order', async ({
  page: staff,
  browser,
}) => {
  localOnly();
  const org = randomUUID();
  const cycle = randomUUID();
  const ownerEmail = `markdown-staff-${org}@example.test`;
  const applicant = await browser.newPage();
  const sql = postgres(process.env.DATABASE_URL!);
  const project = 'Which project did you build?';
  const result = 'What changed?';
  const details =
    'Describe your **contribution**.\n\n- Iterations\n  - First prototype\n\n```text\n## This is example input\n```';
  try {
    await Promise.all([
      signIn(staff, ownerEmail),
      signIn(applicant, `markdown-${org}@example.test`),
    ]);
    await sql.begin(async (tx) => {
      await tx`insert into public.organizations(id,slug,name,description,contact_email)
        values(${org},${org},'Markdown team','Test',${ownerEmail})`;
      await tx`insert into public.memberships(organization_id,user_id,role,display_name)
        select ${org},id,'owner','Interviewer' from auth.users where email=${ownerEmail}`;
      await tx`insert into public.cycles(id,organization_id,slug,title,state,deadline,eligibility,subteams,form_definition)
        values(${cycle},${org},'spring','Spring recruitment','draft',now()+interval '10 days','Students',${tx.json(subteams)},'[]')`;
      await tx`insert into public.cycle_rubrics(cycle_id,definition) values(${cycle},${tx.json(rubric)})`;
    });
    await staff.goto(`/workspace/cycles?org=${org}&cycle=${cycle}`);
    const markdown = staff.getByLabel('Application questions Markdown');
    const question = (index: number) =>
      staff.getByRole('group', { name: `Question ${index}`, exact: true });
    await markdown.fill(`## ${project}\n\n${details}\n\n${result}`);
    await expect(question(2)).toHaveCount(0);
    await markdown.fill(`## ${project}\n\n${details}\n\n## ${result}`);
    await expect(question(2)).toBeVisible();
    await expect(question(3)).toHaveCount(0);
    await question(1).getByLabel('Question type').selectOption('long_text');
    await question(1).getByLabel('Required question').check();
    await question(1).getByLabel('Character limit').fill('280');
    await question(2).getByLabel('Question type').selectOption('single_select');
    await question(2)
      .getByLabel(/Options/)
      .fill('Faster\nSimpler');
    await staff.getByRole('button', { name: 'Save draft', exact: true }).click();
    await expect(staff.getByText('Cycle saved.', { exact: true })).toBeVisible();
    await staff.reload();
    await markdown.fill(`## ${result}\n\n## ${project}\n\n${details}`);
    await expect(question(1).getByLabel(/Options/)).toHaveValue('Faster\nSimpler');
    await expect(question(2).getByLabel('Character limit')).toHaveValue('280');
    await expect(question(2).getByLabel('Required question')).toBeChecked();
    await staff.getByRole('button', { name: 'Save and preview' }).click();
    await staff.getByRole('button', { name: 'Publish cycle' }).click();
    await expect(staff.getByText('Cycle published. Applications are open.')).toBeVisible();

    await applicant.goto(`/teams/${org}/spring/apply`);
    await applicant.getByRole('button', { name: 'Start application' }).click();
    await applicant.getByLabel('Preferred name').fill('Alex');
    await applicant.getByLabel('Graduation year').fill('2029');
    await applicant.getByRole('button', { name: 'Continue', exact: true }).click();
    await applicant.getByLabel('First preference').selectOption('build');
    await applicant.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(applicant.locator('pre code')).toHaveText(/## This is example input/);
    await expect(applicant.locator('li li')).toHaveText('First prototype');
    await applicant.getByLabel(result).selectOption('Simpler');
    await applicant.getByLabel(project).fill('I built a rain gauge.');
    await applicant.getByRole('button', { name: 'Review application' }).click();
    await applicant.getByRole('button', { name: 'Submit application' }).click();
    await expect(applicant.getByRole('heading', { name: 'Your application is in' })).toBeVisible();
    const app = new URL(applicant.url()).pathname.split('/').pop()!;
    const [submitted] = await sql`select snapshot from public.applications where id=${app}`;
    const pairs = submitted.snapshot.form_definition.map((q: { id: string; label: string }) => [
      q.label,
      submitted.snapshot.answers[q.id],
    ]);
    expect(pairs).toEqual([
      [result, 'Simpler'],
      [project, 'I built a rain gauge.'],
    ]);

    await sql.begin(async (tx) => {
      await tx`update public.application_workflow set stage='interview' where application_id=${app}`;
      await tx`insert into public.interview_rubrics(cycle_id,definition) values(${cycle},${tx.json(rubric.slice(0, 1))})`;
      await tx`insert into public.interview_assignments(organization_id,application_id,interviewer_id)
        select ${org},${app},id from auth.users where email=${ownerEmail}`;
    });
    await staff.goto(`/review/${app}?org=${org}&cycle=${cycle}`);
    const spoken = staff.getByLabel('Spoken questions Markdown');
    await spoken.fill(
      '1. Walk through the design.\n   - Describe the first sketch.\n2. What would you change?',
    );
    await staff.getByRole('button', { name: 'Save spoken questions' }).click();
    await expect(
      staff.getByRole('status').filter({ hasText: 'Spoken questions saved.' }),
    ).toBeVisible();
    await staff.reload();
    await expect(spoken).toHaveValue(/Walk through the design\.[\s\S]*What would you change\?/);
    await expect(
      staff.getByText('Describe the first sketch.', { exact: true }).first(),
    ).toBeVisible();
  } finally {
    await applicant.close();
    await sql.end();
  }
});
