import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import postgres from 'postgres';
import { CYCLE, ORG, SPRING_CYCLE, id } from '../../scripts/fixtures';
import { localOnly } from '../auth';
import { signIn } from './sign-in';

test('a reviewer lands on assigned work and can apply to a different team', async ({ page }) => {
  localOnly();
  await signIn(page, 'reviewer8@example.test', `/workspace?org=${ORG}&cycle=${CYCLE}&tab=reviews`);
  await expect(page.getByRole('link', { name: 'Continue reviewing' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Decisions', exact: true })).toHaveCount(0);
  await page.goto('/teams/fieldwork/spring-2027');
  const spring = `/workspace?org=${ORG}&cycle=${SPRING_CYCLE}&tab=reviews`;
  await expect(page.getByRole('link', { name: 'Open cycle workspace' })).toHaveAttribute(
    'href',
    spring,
  );
  await expect(page.getByRole('button', { name: 'Start application' })).toHaveCount(0);
  await page.goto('/teams/fieldwork/spring-2027/apply');
  await expect(page).toHaveURL(spring);
  await page.goto('/teams/lantern/fall-2026/apply');
  await expect(page.getByRole('button', { name: 'Start application' })).toBeVisible();
});

test('an applicant returns to their existing submission and can read a closed draft', async ({
  page,
}) => {
  localOnly();
  await signIn(page, 'applicant175@example.test');
  await expect(page.getByRole('link', { name: 'Team workspace' })).toHaveCount(0);
  await page.goto('/teams/fieldwork/fall-2026/apply');
  await expect(page).toHaveURL(`/applications/${id('application:175')}`);

  const cycle = randomUUID();
  const path = `/teams/fieldwork/${cycle}`;
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  try {
    await sql`insert into public.cycles(id, organization_id, slug, title, state, deadline, eligibility, subteams, form_definition)
      select ${cycle}, organization_id, ${cycle}, 'Portfolio review', 'open', now() + interval '1 day',
        'Students with a portfolio', subteams, form_definition from public.cycles where id = ${CYCLE}`;
    await page.goto(path);
    await expect(page.getByText('Students with a portfolio')).toBeVisible();
    await page.getByRole('button', { name: 'Start application' }).click();
    await expect(page.getByRole('heading', { name: 'About you' })).toBeVisible();
    const draftUrl = page.url();
    await sql`update public.cycles set state = 'closed' where id = ${cycle}`;
    await page.goto(path);
    await page.getByRole('link', { name: 'View saved draft' }).click();
    await expect(page).toHaveURL(draftUrl);
    await expect(page.getByText(/Submissions are closed/)).toBeVisible();
    await page.getByRole('button', { name: /Review draft/ }).click();
    await expect(page.getByRole('button', { name: 'Submit application' })).toHaveCount(0);
    await page.goto(path + '/apply');
    await expect(page).toHaveURL(draftUrl);
  } finally {
    await sql.end();
  }
});
