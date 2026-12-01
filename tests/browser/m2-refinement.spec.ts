import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { inboxCode, localOnly } from '../auth';
import { ORG, CYCLE, id } from '../../scripts/fixtures';

async function signIn(page: Page, email: string, next: string) {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email address').fill(email);
  const since = Date.now();
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByLabel('Six-digit code')).toBeVisible();
  await page.getByLabel('Six-digit code').fill(await inboxCode(email, since));
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page).not.toHaveURL(/sign-in/);
}
async function inspect(page: Page, name: string, width: number) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  if (name.startsWith('assignment'))
    await page.locator('.screening-preview').evaluate((element) => element.scrollIntoView());
  if (name.startsWith('discussion'))
    await page.locator('.discussion-thread').evaluate((element) => element.scrollIntoView());
  await page.screenshot({ path: `docs/screenshots/issue-32/${name}-${width}.png` });
}
test.beforeAll(() => {
  localOnly();
  mkdirSync('docs/screenshots/issue-32', { recursive: true });
});

test('cycle feedback distinguishes local edits, pending saves, failure and saved preview', async ({
  page,
}) => {
  await signIn(page, 'lead@example.test', `/workspace/cycles?org=${ORG}&cycle=new`);
  const title = 'Spring fieldwork recruitment';
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByLabel('Cycle slug').fill(`m2-${randomUUID()}`);
  await page.getByLabel('Eligibility', { exact: true }).fill('Open to all Cornell students.');
  await page
    .getByLabel('Deadline (UTC)', { exact: true })
    .fill(new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 16));
  await page.getByLabel('Identifier 1', { exact: true }).fill('research');
  await page.getByLabel('Name 1', { exact: true }).fill('Research');
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page).toHaveURL(/cycle=[0-9a-f-]{36}/);
  await expect(page.getByText('Saved version', { exact: true })).toBeVisible();
  await page.getByLabel('Title', { exact: true }).fill(`${title} edited`);
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/workspace/cycles?**', async (route) => {
    if (route.request().method() === 'POST') {
      await barrier;
      await route.abort();
    } else await route.continue();
  });
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saving…' })).toBeVisible();
  await expect(page.getByLabel('Title', { exact: true })).toBeDisabled();
  release();
  const failure = page.getByRole('alert').filter({ hasText: 'Unable to save' });
  await expect(failure).toBeFocused();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue(`${title} edited`);
  await page.unrouteAll({ behavior: 'wait' });
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByText('Cycle saved.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add question' }).click();
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove question 1' }).click();
  await page.getByRole('button', { name: 'Save and preview' }).click();
  await expect(page.getByRole('heading', { name: 'Preview and publish' })).toBeFocused();
  await page.getByRole('button', { name: 'Back to editing' }).click();
  await expect(page.getByRole('heading', { name: `${title} edited`, exact: true })).toBeFocused();
  await page.evaluate(() => scrollTo(0, 0));
  await inspect(page, 'cycle-draft-after', 1440);
  await inspect(page, 'cycle-draft-after', 390);
  await page.getByLabel('Public description').fill('Student-led field research.');
  await expect(page.getByText('Unsaved profile changes')).toBeVisible();
  await page.getByRole('button', { name: 'Save public profile' }).click();
  await expect(page.getByText('Public profile saved.', { exact: true })).toBeVisible();
  await page.getByLabel('Public description').fill('Student-led research and design.');
  await expect(page.getByText('Public profile saved.', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Unsaved profile changes')).toBeVisible();
});

test('staff management keeps mobile context, account access and confirmation focus', async ({
  page,
}) => {
  await signIn(page, 'lead@example.test', `/workspace/staff?org=${ORG}&cycle=${CYCLE}`);
  await expect(page.getByRole('heading', { name: 'Team members' })).toBeVisible();
  await inspect(page, 'staff-after', 1440);
  await inspect(page, 'staff-after', 390);
  await expect(page.locator('.workspace-context')).toContainText('Fieldwork Collective');
  const row = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: 'Ada Brooks', exact: true }) });
  await row.getByText('Manage Ada Brooks').click();
  await row.getByRole('button', { name: 'Deactivate', exact: true }).click();
  await expect(row.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await row.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(row.getByRole('button', { name: 'Deactivate', exact: true })).toBeFocused();
  const account = page.getByText('Menu', { exact: true });
  await account.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).not.toHaveURL(/workspace/);
  await signIn(page, 'reviewer3@example.test', `/workspace/staff?org=${ORG}&cycle=${CYCLE}`);
  await expect(page.getByRole('heading', { name: 'Staff directory' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Staff invitations' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Deactivate' })).toHaveCount(0);
});

test('assignment preview restores focus and recovers from competing commits; empty queue clears filters in scope', async ({
  page,
  context,
}) => {
  const path = `/workspace?org=${ORG}&cycle=${CYCLE}&view=unassigned`;
  await signIn(page, 'lead@example.test', path);
  const selection = page.getByRole('checkbox').first();
  const applicationId = await selection.inputValue();
  await selection.check();
  const trigger = page.getByRole('button', { name: 'Preview screening assignments' });
  await trigger.click();
  const heading = page.getByRole('heading', { name: 'Screening assignment preview' });
  await expect(heading).toBeFocused();
  await inspect(page, 'assignment-after', 1440);
  await inspect(page, 'assignment-after', 390);
  await page.getByRole('button', { name: 'Close preview' }).click();
  await expect(trigger).toBeFocused();
  await trigger.press('Enter');
  await expect(heading).toBeFocused();
  const competing = await context.newPage();
  await competing.goto(path);
  await competing.locator(`input[value="${applicationId}"]`).check();
  await competing.getByRole('button', { name: 'Preview screening assignments' }).click();
  await competing.getByRole('button', { name: /^Commit \d assignments?$/ }).click();
  await expect(competing.getByRole('status').filter({ hasText: /^Committed/ })).toBeFocused();
  await page.getByRole('button', { name: /^Commit \d assignments?$/ }).click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'Revision conflict: screening assignments changed.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Refresh preview' }).click();
  await expect(heading).toBeFocused();
  await expect(page.getByRole('button', { name: 'Commit 0 assignments' })).toBeDisabled();
  await page.getByRole('button', { name: 'Close preview' }).click();
  await expect(trigger).toBeFocused();
  await competing.close();
  await page.getByRole('textbox', { name: 'Search applicants' }).fill('no-such-applicant-m2');
  await expect(
    page.getByRole('heading', { name: 'No applications match these filters' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(`/workspace?org=${ORG}&cycle=${CYCLE}`);
  await expect(page.getByRole('textbox', { name: 'Search applicants' })).toHaveValue('');
  await expect(page.getByRole('region', { name: 'Application queue' })).toBeVisible();
  await page.evaluate(() => scrollTo(0, 0));
  await inspect(page, 'queue-after', 390);
  const firstApplicant = page.getByRole('row').nth(1);
  await expect(firstApplicant.getByRole('link').first()).toBeInViewport();
  await expect(firstApplicant.getByRole('link').last()).toBeInViewport();
  await expect(firstApplicant.getByText(/\d of \d reviews/)).toBeVisible();
});

test('review reading desk and unlocked discussion fit both layout boundaries', async ({ page }) => {
  await signIn(page, 'lead@example.test', `/review/${id('application:1')}`);
  await expect(page.getByRole('heading', { name: 'Staff discussion' })).toBeVisible();
  const skipLink = page.getByRole('link', { name: 'Skip to content' });
  await skipLink.focus();
  await skipLink.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [1440, 1200, 1199, 900, 899, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    if (width < 900) await page.getByRole('button', { name: 'Discussion', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Staff discussion' })).toBeVisible();
    await inspect(page, 'discussion-after', width);
  }
  await page.getByLabel('Add a comment').fill('   ');
  await page.getByRole('button', { name: 'Post comment' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Enter 1 to 2,000 characters.' }),
  ).toBeVisible();
  await expect(page.getByLabel('Add a comment')).toBeFocused();
  await page
    .getByLabel('Add a comment')
    .fill('The field research example gives us a useful starting point for discussion.');
  await page.getByRole('button', { name: 'Post comment' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Comment posted.' })).toBeVisible();
  await expect(page.getByLabel('Add a comment')).toBeFocused();
  await inspect(page, 'discussion-posted-after', 390);
});
