import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import postgres from 'postgres';
import { inboxCode, localOnly } from '../auth';
import { ORG, OTHER_ORG, OTHER_CYCLE, id } from '../../scripts/fixtures';
import AxeBuilder from '@axe-core/playwright';
test.beforeAll(() => {
  localOnly();
  mkdirSync('docs/screenshots', { recursive: true });
});
async function signIn(page: Page, email: string, next = '/dashboard') {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email address').fill(email);
  const since = Date.now();
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByLabel('Six-digit code')).toBeVisible();
  await page.getByLabel('Six-digit code').fill(await inboxCode(email, since));
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page).not.toHaveURL(/sign-in/);
}
async function fillReview(page: Page, note: string) {
  for (const criterion of ['motivation', 'learning', 'collaboration']) {
    await page.locator(`#level-${criterion}`).selectOption('3');
    await page
      .locator(`#note-${criterion}`)
      .fill(`${note}: the applicant explains their contribution and what changed after feedback.`);
  }
  await page.getByLabel('Overall recommendation').selectOption('advance');
  await expect(page.locator('.evaluation-panel').getByText(/Saved at/)).toBeVisible();
}
test('public page is usable on mobile and reveals only public fields', async ({ page }) => {
  await page.goto('/teams/fieldwork/fall-2026');
  await expect(page.getByRole('heading', { name: 'Fieldwork Collective' })).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/public-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('link', { name: 'Start application' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect(await page.content()).not.toContain('contributing_review_ids');
  await page.screenshot({ path: 'docs/screenshots/public-mobile.png', fullPage: true });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
test('real email OTP application, independent reviewers, and lead evidence', async ({
  browser,
}) => {
  const applicantContext = await browser.newContext();
  const applicant = await applicantContext.newPage();
  const applicantName = `River ${randomUUID().slice(0, 6)}`;
  await signIn(
    applicant,
    `browser-${randomUUID()}@example.test`,
    '/teams/fieldwork/fall-2026/apply',
  );
  await applicant.getByRole('button', { name: 'Start application' }).click();
  await expect(applicant).toHaveURL(/\/applications\//);
  const app = applicant.url().split('/').pop()!;
  await applicant.getByLabel('Preferred name').fill(applicantName);
  await applicant.getByLabel('Graduation year').fill('2029');
  await applicant.getByLabel('Major').fill('Information science');
  await applicant.getByRole('button', { name: 'Continue', exact: true }).click();
  await applicant.getByLabel('First preference').selectOption('build');
  await applicant.getByRole('button', { name: 'Continue', exact: true }).click();
  await applicant
    .getByLabel('What would you like to work on with us?')
    .fill('I would like to build helpful tools with people who learn by trying.');
  await applicant
    .getByLabel('Tell us about something you learned by making or trying.')
    .fill('I tested a simple prototype in class, listened to feedback, and simplified it.');
  await applicant
    .getByLabel('When have you helped a group move forward?')
    .fill('I organized our study group and followed through on writing up our shared notes.');
  await expect(applicant.getByText(/Saved at/)).toBeVisible();
  await applicant.getByRole('button', { name: 'Review application', exact: true }).click();
  await expect(applicant.getByRole('heading', { name: applicantName })).toBeVisible();
  await applicant.getByRole('button', { name: 'Submit application', exact: true }).click();
  await expect(applicant.getByRole('heading', { name: 'Your application is in' })).toBeVisible();
  await applicant.reload();
  await expect(applicant.getByRole('heading', { name: applicantName })).toBeVisible();
  await applicant.screenshot({ path: 'docs/screenshots/submission-receipt.png', fullPage: true });
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  try {
    for (const n of [1, 2])
      await sql`insert into public.review_assignments(organization_id,application_id,reviewer_id) values(${ORG},${app},${id(`reviewer:${n}`)})`;
  } finally {
    await sql.end();
  }
  const firstContext = await browser.newContext();
  const first = await firstContext.newPage();
  await signIn(
    first,
    'reviewer1@example.test',
    `/review/${app}?from=${encodeURIComponent(`/workspace?tab=reviews&q=${applicantName}`)}`,
  );
  await expect(
    first.getByRole('heading', { name: 'Independent review', exact: true }),
  ).toBeVisible();
  expect((await new AxeBuilder({ page: first }).analyze()).violations).toEqual([]);
  await fillReview(first, 'FIRST_REVIEW_PRIVATE_EVIDENCE');
  await first.evaluate(() => window.scrollTo(0, 0));
  await first.screenshot({ path: 'docs/screenshots/review-desktop.png' });
  await first.route('**/review/**', (route) =>
    route.request().method() === 'POST' ? route.abort() : route.continue(),
  );
  await first.getByRole('button', { name: 'Submit review', exact: true }).click();
  await expect(
    first.getByText(
      'Submission was not confirmed. Your review remains open; retry to check its status.',
    ),
  ).toBeVisible();
  await expect(
    first.getByRole('heading', { name: 'Independent review', exact: true }),
  ).toBeVisible();
  await first.unroute('**/review/**');
  await first.getByRole('button', { name: 'Submit review', exact: true }).click();
  await expect(first.getByRole('heading', { name: 'Submitted review' })).toBeVisible();
  const secondContext = await browser.newContext();
  const second = await secondContext.newPage();
  const responses: string[] = [];
  second.on('response', async (r) => {
    if (r.url().includes('127.0.0.1:3000') && r.headers()['content-type']?.match(/text|json/)) {
      try {
        responses.push(await r.text());
      } catch {}
    }
  });
  await signIn(
    second,
    'reviewer2@example.test',
    `/review/${app}?from=${encodeURIComponent(`/workspace?tab=reviews&q=${applicantName}`)}`,
  );
  await expect(
    second.getByRole('heading', { name: 'Independent review', exact: true }),
  ).toBeVisible();
  expect(await second.content()).not.toContain('FIRST_REVIEW_PRIVATE_EVIDENCE');
  expect(responses.join('')).not.toContain('FIRST_REVIEW_PRIVATE_EVIDENCE');
  await second.setViewportSize({ width: 390, height: 844 });
  await expect(second.getByRole('heading', { name: applicantName })).toBeVisible();
  expect(
    await second.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
  await second.getByRole('button', { name: 'My review', exact: true }).click();
  expect((await new AxeBuilder({ page: second }).analyze()).violations).toEqual([]);
  await fillReview(second, 'SECOND_REVIEW_EVIDENCE');
  await second.evaluate(() => window.scrollTo(0, 0));
  await second.screenshot({ path: 'docs/screenshots/review-mobile.png' });
  await second.getByRole('button', { name: 'Submit review', exact: true }).click();
  await expect(second.getByRole('heading', { name: 'Submitted review' })).toBeVisible();
  await second.getByRole('button', { name: 'Discussion', exact: true }).click();
  await expect(
    second
      .locator('.mobile-discussion')
      .getByText(/FIRST_REVIEW_PRIVATE_EVIDENCE/)
      .first(),
  ).toBeVisible();
  const leadContext = await browser.newContext();
  const lead = await leadContext.newPage();
  await signIn(lead, 'lead@example.test', '/workspace');
  await expect(lead.getByRole('heading', { name: 'Applications' })).toBeVisible();
  await lead.screenshot({ path: 'docs/screenshots/applications-desktop.png' });
  expect((await new AxeBuilder({ page: lead }).analyze()).violations).toEqual([]);
  await lead.getByPlaceholder('Search applicants…').fill(applicantName);
  await expect(lead).toHaveURL(/q=River/);
  await lead.getByRole('link', { name: applicantName }).click();
  await expect(lead.getByText(/FIRST_REVIEW_PRIVATE_EVIDENCE/).first()).toBeVisible();
  await lead.locator('.desktop-discussion').scrollIntoViewIfNeeded();
  await lead.screenshot({ path: 'docs/screenshots/unlocked-evidence.png' });
  await applicant.reload();
  expect(await applicant.content()).not.toContain('FIRST_REVIEW_PRIVATE_EVIDENCE');
  expect(await applicant.content()).not.toContain('deliberation');
  await applicant.goto(`/review/${app}`);
  await expect(applicant.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  await Promise.all([
    applicantContext.close(),
    firstContext.close(),
    secondContext.close(),
    leadContext.close(),
  ]);
});
test('review queue navigation saves drafts and ignores shortcuts inside editors', async ({
  page,
}) => {
  const app = id('application:153');
  await signIn(
    page,
    'reviewer1@example.test',
    `/review/${app}?from=${encodeURIComponent('/workspace?tab=reviews')}`,
  );
  const note = page.locator('#note-motivation');
  const evidence = `Keyboard navigation keeps this evidence draft ${randomUUID()}.`;
  await note.fill(evidence);
  await note.press(']');
  await expect(page).toHaveURL(new RegExp(app));
  await page.getByRole('heading', { name: 'Independent review', exact: true }).click();
  await page.keyboard.press(']');
  await expect(page).not.toHaveURL(new RegExp(app));
  await page.goBack();
  await expect(note).toHaveValue(`${evidence}]`);
});
test('stale tab retains a copy and failed autosave can retry', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await signIn(page, `conflict-${randomUUID()}@example.test`, '/teams/fieldwork/fall-2026/apply');
  await page.getByRole('button', { name: 'Start application' }).click();
  await expect(page).toHaveURL(/\/applications\//);
  const second = await ctx.newPage();
  await second.goto(page.url());
  await page.getByLabel('Preferred name').fill('Saved in tab one');
  await page.getByLabel('Graduation year').focus();
  await expect(page.getByText(/Saved at/)).toBeVisible();
  await second.getByLabel('Preferred name').fill('Unsaved in tab two');
  await second.getByLabel('Graduation year').focus();
  await expect(second.getByText('This draft changed in another tab.')).toBeVisible();
  await second.getByRole('button', { name: 'Load saved version' }).click();
  await expect(second.getByLabel('Preferred name')).toHaveValue('Saved in tab one');
  await second.getByText('Your previous unsaved text').click();
  await expect(second.getByLabel('Previous unsaved application')).toContainText(
    'Unsaved in tab two',
  );
  await second.route('**/applications/**', (route) =>
    route.request().method() === 'POST' ? route.abort() : route.continue(),
  );
  await second.getByLabel('Preferred name').fill('Recovered after retry');
  await second.getByLabel('Graduation year').focus();
  await expect(second.getByText('Not saved — retry')).toBeVisible();
  await expect(second.getByLabel('Preferred name')).toHaveValue('Recovered after retry');
  await second.unroute('**/applications/**');
  await second.getByRole('button', { name: 'Retry save' }).click();
  await expect(second.getByText(/Saved at/)).toBeVisible();
  await second.reload();
  await expect(second.getByLabel('Preferred name')).toHaveValue('Recovered after retry');
  await ctx.close();
});

test('lead creates, reopens and edits a private cycle draft with stale-tab protection', async ({
  page,
  context,
}) => {
  const title = `Spring recruitment ${randomUUID().slice(0, 8)}`;
  const slug = `spring-${randomUUID()}`;
  await signIn(page, 'lead@example.test', `/workspace?org=${ORG}`);
  await page.getByRole('link', { name: 'Cycles & profile' }).click();
  await page.getByRole('link', { name: 'Create draft' }).click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByLabel('Cycle slug').fill(slug);
  await page.getByLabel('Eligibility', { exact: true }).fill('Open to all Cornell students.');
  await page
    .getByLabel('Deadline (UTC)', { exact: true })
    .fill(new Date(Date.now() + 86400000 * 60).toISOString().slice(0, 16));
  await page.getByLabel('Identifier 1', { exact: true }).fill('engineering');
  await page.getByLabel('Name 1', { exact: true }).fill('Engineering');
  await page.getByLabel('Description 1', { exact: true }).fill('Build useful things.');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page).toHaveURL(/cycle=[0-9a-f-]{36}/);
  await page.reload();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(title);
  await expect(page.getByLabel('Name 1', { exact: true })).toHaveValue('Engineering');
  const other = await context.newPage();
  await other.goto(page.url());
  await page.getByLabel('Title', { exact: true }).fill(`${title} edited`);
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByText('Cycle saved.', { exact: true })).toBeVisible();
  await other.getByLabel('Title', { exact: true }).fill('Stale edit to preserve');
  await other.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(other.getByText(/Revision conflict/)).toBeVisible();
  await expect(other.getByLabel('Title', { exact: true })).toHaveValue('Stale edit to preserve');
  await other.getByRole('button', { name: 'loading the saved version' }).click();
  await expect(other.getByLabel('Title', { exact: true })).toHaveValue(`${title} edited`);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({ path: 'docs/screenshots/cycle-management-mobile.png', fullPage: true });
  await other.close();
});

test('owner maintains the public profile and closes then archives a published cycle', async ({
  page,
}) => {
  await signIn(
    page,
    'other-lead@example.test',
    `/workspace/cycles?org=${OTHER_ORG}&cycle=${OTHER_CYCLE}`,
  );
  await expect(page.getByLabel('Title', { exact: true })).toHaveAttribute('readonly', '');
  const deadline = page.getByLabel('Deadline (UTC)', { exact: true });
  const extended = new Date(Date.parse(`${await deadline.inputValue()}:00Z`) + 86400000)
    .toISOString()
    .slice(0, 16);
  await deadline.fill(extended);
  await page.getByRole('button', { name: 'Save cycle changes' }).click();
  await expect(page.getByText('Cycle saved.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(deadline).toHaveValue(extended);
  await page.getByLabel('Public description').fill('A team building thoughtful campus tools.');
  await page.getByLabel('Contact email', { exact: true }).fill('recruitment@example.test');
  await page.getByRole('button', { name: 'Save public profile' }).click();
  await expect(page.getByText('Public profile saved.', { exact: true })).toBeVisible();
  await page.getByLabel('Cycle state').selectOption('closed');
  await page.getByRole('button', { name: 'Save cycle changes' }).click();
  await expect(page.getByLabel('Cycle state')).toHaveValue('closed');
  await page.reload();
  await expect(page.getByLabel('Cycle state')).toHaveValue('closed');
  await page.getByLabel('Cycle state').selectOption('archived');
  await page.getByRole('button', { name: 'Save cycle changes' }).click();
  await expect(page.getByLabel('Cycle state')).toBeDisabled();
  await page.reload();
  await expect(page.getByLabel('Cycle state')).toHaveValue('archived');
  await page.goto('/teams/lantern/fall-2026');
  await expect(page.getByText('Applications closed', { exact: true })).toBeVisible();
  await expect(
    page.getByText('A team building thoughtful campus tools.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'recruitment@example.test' })).toBeVisible();
});
