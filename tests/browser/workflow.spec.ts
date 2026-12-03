import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import postgres from 'postgres';
import { inboxCode, localOnly } from '../auth';
import { createQueueCycles } from '../queue-fixtures';
import { resumePdf } from '../resume-fixture';
import {
  ORG,
  CYCLE,
  SPRING_CYCLE,
  OTHER_ORG,
  OTHER_CYCLE,
  applicantName,
  draft,
  id,
  questions,
  rubric,
  subteams,
  reviewerNames,
} from '../../scripts/fixtures';
import AxeBuilder from '@axe-core/playwright';
test.beforeAll(async () => {
  localOnly();
  mkdirSync('docs/screenshots', { recursive: true });
  // The preceding browser suite signs in repeatedly as the same seeded owner.
  const sql = postgres(process.env.DATABASE_URL!);
  try {
    await sql`delete from private.rate_limit_buckets where operation in ('otp_send', 'otp_verify')
      and subject = (select extensions.hmac(convert_to('lead@example.test', 'UTF8'), secret, 'sha256')
        from private.otp_rate_key)`;
  } finally {
    await sql.end();
  }
});
async function signIn(page: Page, email: string, next = '/dashboard') {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  await enterOtp(page, email);
}
async function enterOtp(page: Page, email: string) {
  await page.getByLabel('Email address').fill(email);
  const since = Date.now();
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByLabel('Six-digit code')).toBeVisible();
  await page.getByLabel('Six-digit code').fill(await inboxCode(email, since));
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page).not.toHaveURL(/sign-in/);
}

test('leads can retry a failed notification from the workspace', async ({ page }) => {
  await signIn(page, 'lead@example.test', `/workspace/staff?org=${ORG}`);
  const email = `browser-notification-${randomUUID()}@example.test`;
  await page.getByLabel('Invitee email').fill(email);
  await page.getByLabel('Invitation role').selectOption('reviewer');
  await page.getByRole('button', { name: 'Create invitation' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: email })).toBeVisible();

  const sql = postgres(process.env.DATABASE_URL!);
  try {
    const result = await sql`update public.outbox_events e
      set status = 'failed', next_attempt_at = null, attempt_count = 5, failure_summary = 'provider_rejected'
      from public.staff_invitations i where e.invitation_id = i.id and i.email = ${email}`;
    expect(result.count).toBe(1);
    await page.getByRole('link', { name: 'Notifications' }).click();
    await page.getByRole('combobox', { name: 'Notification scope' }).selectOption('staff');
    const notification = page.getByRole('listitem').filter({ hasText: email });
    await expect(notification.getByText(/Event ID [a-f0-9-]{36}/)).toBeVisible();
    await expect(notification.getByText('Send failed', { exact: true })).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/#[a-f0-9]{64}/);
    await notification.getByRole('button', { name: 'Retry email' }).press('Enter');
    await expect(notification.getByText('Queued', { exact: true })).toBeVisible();
    await expect(notification.getByRole('button', { name: 'Retry email' })).toHaveCount(0);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  } finally {
    await sql.end();
  }
});

test('an open invitation page can sign in from the complete link', async ({ page }) => {
  const path = `/invitations/${randomUUID()}`;
  await page.goto(path);
  const signInButton = page.getByRole('button', { name: 'Sign in to continue' });
  await signInButton.click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Open the original invitation link' }),
  ).toBeVisible();

  // Opening the complete link in the same tab changes only the fragment.
  await page.goto(`${path}#${'a'.repeat(64)}`);
  await signInButton.click();
  await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(path)}`);
});

test('staff invitation survives email OTP and opens the invited reviewer workspace', async ({
  page,
  browser,
}) => {
  const directory = `/workspace/staff?org=${ORG}`;
  await signIn(page, 'lead@example.test', directory);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const email = `browser-invite-${randomUUID()}@example.test`;
  await page.getByLabel('Invitee email').fill(email);
  await page.getByLabel('Invitation role').selectOption('reviewer');
  await page.getByRole('button', { name: 'Create invitation' }).click();
  const row = page.getByRole('listitem').filter({ hasText: email });
  await expect(row.getByText('reviewer · Pending')).toBeVisible();
  const link = await page.getByLabel('Invitation link').inputValue();
  await page.getByRole('button', { name: 'Copy invitation link' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Invitation link copied.' }),
  ).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

  const context = await browser.newContext();
  try {
    const invitee = await context.newPage();
    const requestUrls: string[] = [];
    invitee.on('request', (request) => requestUrls.push(request.url()));
    const { pathname, hash } = new URL(link);
    expect(hash).toMatch(/^#[a-f0-9]{64}$/);
    await invitee.goto(link);
    await expect(invitee).toHaveURL(new URL(pathname, link).href);
    await invitee.getByRole('button', { name: 'Sign in to continue' }).click();
    await expect(invitee).toHaveURL(`/sign-in?next=${encodeURIComponent(pathname)}`);
    await enterOtp(invitee, 'other-applicant@example.test');
    await invitee.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(
      invitee.getByRole('alert').filter({ hasText: 'different email address' }),
    ).toContainText('verify the address your team invited');
    expect((await new AxeBuilder({ page: invitee }).analyze()).violations).toEqual([]);
    await invitee.getByRole('button', { name: 'Use a different email' }).click();
    await enterOtp(invitee, email);
    await expect(invitee).toHaveURL(new URL(pathname, link).href);
    await invitee.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(invitee).toHaveURL(`/workspace?org=${ORG}&cycle=${SPRING_CYCLE}&tab=reviews`);
    await expect(invitee.getByRole('link', { name: 'My reviews' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(invitee.getByRole('link', { name: 'Cycles & profile' })).toHaveCount(0);
    expect(requestUrls.some((url) => url.includes(hash.slice(1)))).toBe(false);
    await invitee.goto(directory);
    await expect(invitee.getByRole('heading', { name: 'Staff invitations' })).toHaveCount(0);
  } finally {
    await context.close();
  }
  await page.reload();
  await expect(row.getByText('reviewer · Accepted')).toBeVisible();

  const revoked = `browser-revoke-${randomUUID()}@example.test`;
  await page.getByLabel('Invitee email').fill(revoked);
  await page.getByRole('button', { name: 'Create invitation' }).click();
  await page.getByRole('button', { name: `Revoke invitation for ${revoked}` }).click();
  const confirmation = page.getByRole('dialog', { name: 'Revoke this invitation?' });
  await expect(confirmation.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('button', { name: `Revoke invitation for ${revoked}` }),
  ).toBeFocused();
  await page.getByRole('button', { name: `Revoke invitation for ${revoked}` }).click();
  await confirmation.getByRole('button', { name: 'Confirm invitation revocation' }).click();
  const revokedRow = page.getByRole('listitem').filter({ hasText: revoked });
  await expect(revokedRow.getByText('reviewer · Revoked')).toBeVisible();
});
async function fillReview(page: Page, note: string) {
  for (const criterion of rubric) {
    const group = page
      .locator('.evaluation-panel')
      .getByRole('group', { name: criterion.name, exact: true });
    await group.getByLabel('Assessment').selectOption('3');
    await group
      .getByLabel('Supporting evidence')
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
  await expect(page.getByRole('heading', { name: 'Fieldwork Collective' })).toBeInViewport();
  await expect(page.getByRole('link', { name: 'Sign in to apply' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect(await page.content()).not.toContain('contributing_review_ids');
  await page.screenshot({ path: 'docs/screenshots/public-mobile.png', fullPage: true });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
test('real email OTP application through screening, staff discussion, and interview', async ({
  browser,
  baseURL,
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
  await applicant.getByRole('button', { name: 'Continue', exact: true }).press('Enter');
  await expect(applicant.getByRole('heading', { name: 'Application answers' })).toBeFocused();
  const errors = applicant.getByRole('alert').filter({ hasText: 'Please check these fields' });
  await expect(errors).toHaveCount(0);
  await applicant.getByRole('button', { name: 'Review application' }).press('Enter');
  await expect(errors).toBeFocused();
  await errors
    .getByRole('button', { name: /Tell us about something you learned by making or trying/ })
    .press('Enter');
  await expect(
    applicant.getByLabel('Tell us about something you learned by making or trying.'),
  ).toBeFocused();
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
  await applicant.setViewportSize({ width: 390, height: 844 });
  const resume = applicant.locator('.resume-field');
  const resumeInput = resume.getByLabel(/Résumé/);
  const upload = resume.getByRole('button', { name: 'Upload résumé' });
  await resumeInput.setInputFiles({
    name: 'resume.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('This is not a PDF'),
  });
  await resumeInput.press('Tab');
  await expect(upload).toBeFocused();
  await applicant.route('**/resume', (route) => route.abort());
  await upload.press('Enter');
  await expect(resume.getByRole('alert')).toHaveText(/could not be confirmed/);
  await applicant.unroute('**/resume');
  await upload.press('Enter');
  await expect(resume.getByRole('alert')).toHaveText('Choose a valid PDF file.');
  await expect(resumeInput).toHaveAttribute('aria-invalid', 'true');
  const pdf = resumePdf('browser résumé');
  await resumeInput.setInputFiles({ name: 'resume.pdf', mimeType: 'application/pdf', buffer: pdf });
  let releaseUpload!: () => void;
  const waitForUpload = new Promise<void>((resolve) => {
    releaseUpload = resolve;
  });
  await applicant.route('**/resume', async (route) => {
    await waitForUpload;
    await route.continue();
  });
  await upload.press('Enter');
  try {
    await expect(resume.getByRole('status')).toHaveText('Uploading résumé…');
    await expect(applicant.getByRole('button', { name: 'Submit application' })).toBeDisabled();
  } finally {
    releaseUpload();
  }
  await expect(resume.getByRole('status')).toHaveText('Résumé attached.');
  await applicant.unroute('**/resume');
  expect(
    await applicant.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
  expect(
    (await new AxeBuilder({ page: applicant }).include('.resume-field').analyze()).violations,
  ).toEqual([]);
  await expect(applicant.getByRole('heading', { name: applicantName })).toBeVisible();
  await applicant.setViewportSize({ width: 1440, height: 1000 });
  await applicant.getByRole('button', { name: 'Submit application', exact: true }).click();
  await expect(applicant.getByRole('heading', { name: 'Your application is in' })).toBeVisible();
  await applicant.reload();
  await expect(applicant.getByRole('heading', { name: applicantName })).toBeVisible();
  const resumePath = `/applications/${app}/resume`;
  const ownerDownload = applicant.waitForEvent('download');
  await applicant.getByRole('link', { name: 'Download résumé (PDF)' }).press('Enter');
  const receiptResume = await ownerDownload;
  expect(receiptResume.suggestedFilename()).toBe('resume.pdf');
  expect(await readFile(await receiptResume.path())).toEqual(pdf);
  expect((await applicant.request.delete(resumePath)).status()).toBe(409);
  await applicant.screenshot({ path: 'docs/screenshots/submission-receipt.png', fullPage: true });
  const queue = `/workspace?org=${ORG}&cycle=${CYCLE}&q=${encodeURIComponent(applicantName)}`;
  const firstContext = await browser.newContext();
  const first = await firstContext.newPage();
  await signIn(first, 'reviewer1@example.test', queue);
  await expect(first.getByRole('heading', { name: 'My reviews' })).toBeVisible();
  await expect(first.getByRole('link', { name: applicantName })).toHaveCount(0);
  expect((await first.request.get(resumePath)).status()).toBe(404);
  await expect(first.getByRole('button', { name: 'Preview screening assignments' })).toHaveCount(0);

  const assignmentContext = await browser.newContext();
  try {
    const assigner = await assignmentContext.newPage();
    await signIn(assigner, 'lead@example.test', queue);
    await assigner.getByRole('checkbox', { name: `Select ${applicantName} for screening` }).check();
    await assigner.getByRole('button', { name: 'Preview screening assignments' }).click();
    await expect(
      assigner.getByRole('heading', { name: 'Screening assignment preview' }),
    ).toBeFocused();
    const slots = assigner.getByRole('group', { name: applicantName });
    const firstSlot = slots.getByLabel('Reviewer for slot 1');
    const secondSlot = slots.getByLabel('Reviewer for slot 2');
    await firstSlot.selectOption('');
    await secondSlot.selectOption('');
    await firstSlot.selectOption({ label: reviewerNames[0] });
    await expect(secondSlot.locator('option', { hasText: reviewerNames[0] })).toBeDisabled();
    await secondSlot.selectOption({ label: reviewerNames[1] });
    const workload = assigner.getByRole('table', { name: 'Pending review workload in this cycle' });
    await expect(
      workload
        .getByRole('row', { name: new RegExp(reviewerNames[0]) })
        .getByRole('cell')
        .nth(1),
    ).toHaveText('1');
    await assigner.setViewportSize({ width: 390, height: 844 });
    expect(
      await assigner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    expect(
      (await new AxeBuilder({ page: assigner }).include('.screening-assignments').analyze())
        .violations,
    ).toEqual([]);
    await first.reload();
    await expect(first.getByRole('link', { name: applicantName })).toHaveCount(0);
    await assigner.getByRole('button', { name: 'Commit 2 assignments' }).click();
    await expect(
      assigner.getByRole('status').filter({ hasText: 'Committed 2 screening assignments.' }),
    ).toBeVisible();
  } finally {
    await assignmentContext.close();
  }
  await first.reload();
  await expect(first.getByRole('link', { name: applicantName })).toBeVisible();
  await first.getByRole('link', { name: applicantName }).click();
  await expect(
    first.getByRole('heading', { name: 'Independent review', exact: true }),
  ).toBeVisible();
  expect((await new AxeBuilder({ page: first }).analyze()).violations).toEqual([]);
  const staffDownload = first.waitForEvent('download');
  await first.getByRole('link', { name: 'Download résumé (PDF)' }).press('Enter');
  expect(await readFile(await (await staffDownload).path())).toEqual(pdf);
  const staffResponse = await first.request.get(resumePath);
  expect(staffResponse.headers()['cache-control']).toBe('private, no-store');
  expect((await first.request.delete(resumePath)).status()).toBe(404);
  await fillReview(first, 'FIRST_REVIEW_PRIVATE_EVIDENCE');
  await first.evaluate(() => window.scrollTo(0, 0));
  await first.screenshot({ path: 'docs/screenshots/review-desktop.png' });
  await first.route('**/review/**', (route) =>
    route.request().method() === 'POST' ? route.abort() : route.continue(),
  );
  await first.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(
    first.getByText(
      'Submission was not confirmed. Your review remains open; retry to check its status.',
    ),
  ).toBeVisible();
  await expect(
    first.getByRole('heading', { name: 'Independent review', exact: true }),
  ).toBeVisible();
  await first.unroute('**/review/**');
  await first.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(first.getByRole('heading', { name: 'Submitted review' })).toBeVisible();
  const secondContext = await browser.newContext();
  const second = await secondContext.newPage();
  const preGateComment = 'PRE_GATE_DISCUSSION_FIXTURE';
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  try {
    await sql`insert into public.discussion_posts
      (application_id,organization_id,author_id,author_name,request_id,body)
      values(${app},${ORG},${id('owner')},'Test fixture',${randomUUID()},${preGateComment})`;
  } finally {
    await sql.end();
  }
  const appOrigin = new URL(baseURL!).origin;
  const responses: string[] = [];
  second.on('response', async (r) => {
    if (new URL(r.url()).origin === appOrigin && r.headers()['content-type']?.match(/text|json/)) {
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
  expect(await second.content()).toContain('FIRST_REVIEW_PRIVATE_EVIDENCE');
  expect(responses.join('')).toContain('FIRST_REVIEW_PRIVATE_EVIDENCE');
  expect(await second.content()).toContain(preGateComment);
  expect(responses.join('')).toContain(preGateComment);
  await second.setViewportSize({ width: 390, height: 844 });
  await expect(second.getByRole('heading', { name: applicantName })).toBeVisible();
  expect(
    await second.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
  const discussionTab = second.getByRole('button', { name: 'Discussion', exact: true });
  await discussionTab.press('Enter');
  await expect(second.getByText(/Discussion and peer reviews unlock/)).toHaveCount(0);
  await expect(second.getByRole('textbox', { name: 'Add a comment' })).toHaveCount(1);
  await second.getByRole('button', { name: 'My review', exact: true }).click();
  expect((await new AxeBuilder({ page: second }).analyze()).violations).toEqual([]);
  await fillReview(second, 'SECOND_REVIEW_EVIDENCE');
  await second.evaluate(() => window.scrollTo(0, 0));
  await second.screenshot({ path: 'docs/screenshots/review-mobile.png' });
  const fixtureDb = postgres(process.env.DATABASE_URL!, { max: 1 });
  try {
    await fixtureDb`delete from public.discussion_posts where application_id=${app} and body=${preGateComment}`;
  } finally {
    await fixtureDb.end();
  }
  await second.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(second.getByRole('heading', { name: 'Submitted review' })).toBeVisible();
  await discussionTab.press('Enter');
  await expect(second.getByText(/FIRST_REVIEW_PRIVATE_EVIDENCE/).first()).toBeVisible();
  const thread = second.getByRole('region', { name: 'Staff discussion' });
  await expect(thread.getByText('No comments yet.')).toBeVisible();
  const field = thread.getByRole('textbox', { name: 'Add a comment' });
  const post = thread.getByRole('button', { name: 'Post comment' });
  const comment = '<b>PRIVATE_DISCUSSION_BROWSER</b> Follow up about the prototype.';
  await field.fill(comment);
  await field.press('Tab');
  await expect(post).toBeFocused();

  // The action commits, but the browser loses the response to the first attempt.
  let releaseResponse!: () => void;
  const waitForPending = new Promise<void>((resolve) => {
    releaseResponse = resolve;
  });
  await second.route('**/review/**', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await route.fetch();
    await waitForPending;
    await route.abort();
  });
  await post.press('Enter');
  try {
    await expect(thread.getByRole('status')).toHaveText('Posting comment…');
    await expect(post).toBeDisabled();
  } finally {
    releaseResponse();
  }
  await expect(thread.getByRole('alert')).toHaveText(/Posting could not be confirmed/);
  await expect(field).toHaveValue(comment);
  await second.unroute('**/review/**');
  await post.press('Enter');
  await expect(thread.getByRole('status')).toHaveText('Comment posted.');
  await expect(field).toHaveValue('');
  const posted = thread.getByRole('listitem').filter({ hasText: comment });
  await expect(posted).toHaveCount(1);
  await expect(posted.getByText(comment, { exact: true })).toBeVisible();
  await expect(posted.getByText(reviewerNames[1], { exact: true })).toBeVisible();
  await expect(posted.locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/);
  expect(
    await second.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
  expect((await new AxeBuilder({ page: second }).analyze()).violations).toEqual([]);
  const leadContext = await browser.newContext();
  const lead = await leadContext.newPage();
  await signIn(lead, 'lead@example.test', `/workspace?org=${ORG}&cycle=${CYCLE}`);
  await expect(lead.getByRole('heading', { name: 'Applications' })).toBeVisible();
  await lead.screenshot({ path: 'docs/screenshots/applications-desktop.png' });
  expect((await new AxeBuilder({ page: lead }).analyze()).violations).toEqual([]);
  await lead.getByPlaceholder('Search applicants…').fill(applicantName);
  await expect(lead).toHaveURL(/q=River/);
  await lead.getByRole('link', { name: applicantName }).click();
  await expect(lead.getByText(/FIRST_REVIEW_PRIVATE_EVIDENCE/).first()).toBeVisible();
  await lead.locator('.discussion-column').scrollIntoViewIfNeeded();
  await expect(lead.getByText(comment, { exact: true })).toHaveCount(1);
  await lead.screenshot({ path: 'docs/screenshots/unlocked-evidence.png' });
  const leadInterview = lead.getByRole('region', { name: 'Interview', exact: true });
  const selectInterviewer = leadInterview.getByLabel('Interviewer', { exact: true });
  await expect(selectInterviewer).toBeVisible();
  await selectInterviewer.selectOption(id('reviewer:3'));
  await leadInterview.getByRole('button', { name: 'Edit interview rubric' }).click();
  await leadInterview.getByLabel('Criterion name').fill('Technical reasoning');
  await leadInterview.getByRole('button', { name: 'Assign interviewer' }).click();
  await expect(leadInterview.getByText(/Evaluation pending/)).toBeVisible();
  await expect(leadInterview.getByRole('button', { name: 'Mark decision-ready' })).toHaveCount(0);

  const interviewerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const interviewer = await interviewerContext.newPage();
    await signIn(interviewer, 'reviewer3@example.test', queue);
    const row = interviewer.getByRole('row', { name: new RegExp(applicantName) });
    await interviewer.getByRole('combobox', { name: 'My progress' }).selectOption('incomplete');
    await expect(row.getByRole('cell', { name: 'To do', exact: true })).toBeVisible();
    await row.getByRole('link', { name: 'Open interview' }).click();
    await expect(interviewer).toHaveURL(/#interview-heading$/);
    await expect(interviewer.getByRole('button', { name: 'My review', exact: true })).toHaveCount(
      0,
    );
    const panel = interviewer.getByRole('region', { name: 'Interview', exact: true });
    await expect(panel.getByRole('heading', { name: 'Technical reasoning' })).toBeVisible();
    const assessment = panel.getByLabel('Assessment', { exact: true });
    const note = panel.getByLabel(/Supporting evidence/);
    const submit = panel.getByRole('button', { name: 'Submit interview evaluation' });
    await submit.click();
    await expect(assessment).toBeFocused();
    await assessment.selectOption('3');
    await note.fill('PRIVATE_INTERVIEW_BROWSER_DRAFT');
    await panel.getByRole('button', { name: 'Save interview draft' }).click();
    await expect(panel.getByRole('status')).toHaveText('Draft saved.');
    await interviewer.reload();
    await expect(note).toHaveValue('PRIVATE_INTERVIEW_BROWSER_DRAFT');
    const leadDraftResponse = await lead.reload();
    expect(await leadDraftResponse?.text()).not.toContain('PRIVATE_INTERVIEW_BROWSER_DRAFT');
    expect(await lead.content()).not.toContain('PRIVATE_INTERVIEW_BROWSER_DRAFT');
    expect(
      (await new AxeBuilder({ page: interviewer }).include('.interview-workspace').analyze())
        .violations,
    ).toEqual([]);
    expect(
      await interviewer.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await note.fill('PRIVATE_INTERVIEW_BROWSER_SUBMITTED');
    await panel.getByLabel('Interview recommendation').selectOption('advance');
    await submit.click();
    await expect(panel.getByRole('heading', { name: 'Submitted evaluation' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Save interview draft' })).toHaveCount(0);
  } finally {
    await interviewerContext.close();
  }

  await lead.reload();
  await expect(leadInterview.getByText('PRIVATE_INTERVIEW_BROWSER_SUBMITTED')).toBeVisible();
  await leadInterview.getByRole('button', { name: 'Mark decision-ready' }).click();
  await expect(lead.locator('.document-topline')).toContainText('Decision ready');
  await lead.getByRole('button', { name: 'Back to applications' }).click();
  const decided = lead.getByRole('row', { name: new RegExp(applicantName) });
  await expect(decided.getByText('Decision ready')).toBeVisible();
  await expect(decided.getByText('2 of 2 reviews')).toBeVisible();

  const receipt = await applicant.reload();
  expect(await receipt?.text()).not.toContain('PRIVATE_INTERVIEW_BROWSER_');
  expect(await applicant.content()).not.toContain('FIRST_REVIEW_PRIVATE_EVIDENCE');
  expect(await receipt?.text()).not.toContain('PRIVATE_DISCUSSION_BROWSER');
  expect(await applicant.content()).not.toContain('PRIVATE_DISCUSSION_BROWSER');
  expect(await applicant.content()).not.toContain('deliberation');
  const denied = await applicant.goto(`/review/${app}`);
  await expect(applicant.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  expect(await denied?.text()).not.toContain('PRIVATE_DISCUSSION_BROWSER');
  expect(await denied?.text()).not.toContain('PRIVATE_INTERVIEW_BROWSER_');

  const revokeDb = postgres(process.env.DATABASE_URL!, { max: 1 });
  try {
    await revokeDb`update public.review_assignments set state='revoked'
      where application_id=${app} and reviewer_id=${id('reviewer:2')}`;
  } finally {
    await revokeDb.end();
  }
  await field.fill('This open tab has lost access.');
  await post.click();
  await expect(thread.getByRole('alert')).toHaveText('Discussion unavailable');
  await expect(field).toHaveValue('This open tab has lost access.');
  const revoked = await second.reload();
  await expect(second.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  expect(await revoked?.text()).not.toContain('PRIVATE_DISCUSSION_BROWSER');
  await Promise.all([
    applicantContext.close(),
    firstContext.close(),
    secondContext.close(),
    leadContext.close(),
  ]);
});

test('owner previews and publishes a selected decision to the applicant portal', async ({
  page,
  browser,
}) => {
  const queue = `/workspace?org=${ORG}&cycle=${CYCLE}`;
  const review = (n: number) =>
    `/review/${id(`application:${n}`)}?org=${ORG}&cycle=${CYCLE}&from=${encodeURIComponent(queue)}`;
  const decisions = [
    {
      n: 24,
      outcome: 'accepted',
      label: 'Accepted',
      message: 'Welcome to Fieldwork.\n\nSee you at kickoff.',
    },
    {
      n: 25,
      outcome: 'waitlisted',
      label: 'Waitlisted',
      message: 'We have added you to the waitlist.',
    },
    {
      n: 26,
      outcome: 'rejected',
      label: 'Rejected',
      message: 'Thank you for your time this cycle.',
    },
  ];
  const draft = page.getByRole('region', { name: 'Draft decision' });

  await signIn(page, 'lead@example.test', review(decisions[0].n));
  for (const [index, decision] of decisions.entries()) {
    if (index) await page.goto(review(decision.n));
    await page.getByRole('button', { name: 'Skip interview and mark ready' }).click();
    await expect(page.locator('.document-topline')).toContainText('Decision ready');
    await draft.getByLabel('Outcome').selectOption(decision.outcome);
    if (decision.outcome === 'accepted')
      await draft.getByLabel('Accepted subteam (optional)').selectOption('build');
    await draft.getByLabel('Internal rationale').fill('PRIVATE_DRAFT_DECISION_BROWSER');
    await draft.getByLabel('Applicant message').fill(decision.message);
    await draft.getByRole('button', { name: 'Save draft decision' }).click();
    await expect(draft.getByRole('status')).toHaveText('Decision draft saved.');
  }

  await page.goto(review(27));
  await page.getByRole('button', { name: 'Skip interview and mark ready' }).click();
  await expect(page.locator('.document-topline')).toContainText('Decision ready');
  await draft.getByLabel('Outcome').selectOption('waitlisted');
  await draft.getByRole('button', { name: 'Save draft decision' }).click();
  await expect(draft.getByRole('status')).toHaveText('Decision draft saved.');
  await draft.getByRole('link', { name: 'Decision preview' }).click();

  const ready = page.getByRole('region', { name: 'Ready to publish' });
  const blocked = page.getByRole('region', { name: 'Needs attention' });
  const filters = page.getByRole('search', { name: 'Decision filters' });
  await expect(ready.getByRole('heading', { name: 'Ready to publish (3)' })).toBeVisible();
  for (const decision of decisions) {
    const row = ready.getByRole('listitem').filter({ hasText: applicantName(decision.n) });
    await expect(row).toContainText(decision.label);
    expect(await row.locator('.decision-preview-message').textContent()).toBe(decision.message);
  }
  await expect(blocked.getByText(applicantName(27))).toBeVisible();
  await expect(blocked.getByText('Applicant message is missing.')).toBeVisible();
  expect(await page.content()).not.toContain('PRIVATE_DRAFT_DECISION_BROWSER');

  await page.setViewportSize({ width: 390, height: 844 });
  await filters.getByLabel('Outcome').selectOption('accepted');
  await filters.getByLabel('Accepted subteam').selectOption('build');
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(ready.getByRole('heading', { name: 'Ready to publish (1)' })).toBeVisible();
  await expect(ready.getByText('Accepted · Build')).toBeVisible();
  await expect(ready.getByText(applicantName(25))).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await new AxeBuilder({ page }).include('#main').analyze()).violations).toEqual([]);

  await ready.getByRole('link', { name: applicantName(24) }).click();
  await expect(draft.getByLabel('Applicant message')).toHaveValue(decisions[0].message);
  await draft.getByLabel('Applicant message').fill('Updated kickoff details.');
  await draft.getByRole('button', { name: 'Save draft decision' }).click();
  await expect(draft.getByRole('status')).toHaveText('Decision draft saved.');
  await draft.getByRole('link', { name: 'Decision preview' }).click();
  await expect(ready.getByText('Updated kickoff details.')).toBeVisible();

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const applicant = await context.newPage();
    await signIn(applicant, 'applicant24@example.test', '/dashboard');
    const application = applicant.getByRole('link', { name: /Fall 2026 recruitment/ });
    await expect(application).toContainText('Received');
    await application.click();
    await expect(applicant).toHaveURL(`/applications/${id('application:24')}`);
    const decision = applicant.getByRole('region', { name: 'Decision', exact: true });
    await expect(decision).toHaveCount(0);
    expect(await applicant.content()).not.toContain('Updated kickoff details.');

    const recipient = ready.getByRole('listitem').filter({ hasText: 'applicant24@example.test' });
    await expect(recipient.getByText('Accepted · Build')).toBeVisible();
    await recipient.getByRole('checkbox').check();
    await applicant.reload();
    await expect(decision).toHaveCount(0);
    await ready.getByRole('button', { name: 'Confirm publication' }).click();
    await expect(ready.getByRole('status')).toHaveText('1 decision published.');
    await expect(ready.getByRole('status')).toBeFocused();
    await expect(ready.getByText('applicant24@example.test')).toHaveCount(0);
    await expect(ready.getByText('applicant25@example.test')).toBeVisible();
    await expect(ready.getByText('applicant26@example.test')).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'Published', exact: true })
        .getByText('applicant24@example.test'),
    ).toBeVisible();

    await page.goto(review(24));
    await page.getByRole('link', { name: 'Application activity' }).click();
    const activity = page.getByRole('region', { name: 'Application activity' });
    await expect(activity.getByText('Decision published', { exact: true })).toBeVisible();
    await expect(
      activity.getByText('Application marked decision-ready', { exact: true }),
    ).toBeVisible();
    await expect(activity.getByText('Screening completed', { exact: true })).toBeVisible();
    await expect(activity.getByText(/Version 1/)).toBeVisible();
    await expect(activity.locator('time').first()).toHaveAttribute('datetime', /^\d{4}-/);
    await expect(activity).not.toContainText('PRIVATE_DRAFT_DECISION_BROWSER');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(
      (await new AxeBuilder({ page }).include('#application-activity').analyze()).violations,
    ).toEqual([]);

    await applicant.reload();
    await expect(decision).toContainText('Accepted · Build');
    await expect(decision).toContainText('Updated kickoff details.');
    expect(await applicant.content()).not.toContain('PRIVATE_DRAFT_DECISION_BROWSER');
    expect(await applicant.content()).not.toContain(decisions[1].message);
    expect(
      (await new AxeBuilder({ page: applicant }).include('#main').analyze()).violations,
    ).toEqual([]);
    await applicant.getByRole('main').getByRole('link', { name: 'My applications' }).click();
    await expect(application).toContainText('Accepted');
    await page.goto(queue + '&view=published');
    const publishedRow = page.getByRole('row').filter({ hasText: applicantName(24) });
    await publishedRow.getByRole('link', { name: 'View publication' }).click();
    await expect(page).toHaveURL(new RegExp('#decision-' + id('application:24') + '$'));
    await expect(page.getByRole('region', { name: 'Published', exact: true })).toContainText(
      'applicant24@example.test',
    );
  } finally {
    await context.close();
  }
});

test('recusal and revocation free slots for independent replacement reviews', async ({
  page: lead,
  browser,
}) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  let cycle: string;
  let app: string;
  try {
    [cycle] = await createQueueCycles(sql, [1]);
    const [row] = await sql<
      { id: string }[]
    >`select id from public.applications where cycle_id=${cycle}`;
    app = row.id;
    await sql`insert into public.review_assignments(organization_id,application_id,reviewer_id)
      values(${ORG},${app},${id('reviewer:1')})`;
  } finally {
    await sql.end();
  }
  const reviewPath = `/review/${app}`;
  const contexts = await Promise.all(Array.from({ length: 3 }, () => browser.newContext()));
  try {
    const [recusing, first, second] = await Promise.all(
      contexts.map((context) => context.newPage()),
    );
    await Promise.all([
      signIn(lead, 'lead@example.test', reviewPath),
      signIn(recusing, 'reviewer1@example.test', reviewPath),
    ]);
    const management = lead.getByRole('region', { name: 'Manage screening assignments' });
    const openSlots = management.getByRole('status').filter({ hasText: /open screening slot/ });
    await expect(openSlots).toHaveText('0 open screening slots');
    await expect(
      recusing.getByRole('region', { name: 'Manage screening assignments' }),
    ).toHaveCount(0);
    const recuse = recusing.getByRole('button', { name: 'Recuse from review' });
    await recuse.click();
    const dialog = recusing.getByRole('dialog', { name: 'Recuse from this review?' });
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    expect(
      (await new AxeBuilder({ page: recusing }).include('.assignment-confirmation[open]').analyze())
        .violations,
    ).toEqual([]);
    await recusing.keyboard.press('Escape');
    await expect(recuse).toBeFocused();
    await recuse.click();
    await dialog.getByRole('button', { name: 'Confirm recusal' }).click();
    await expect(recusing.getByRole('heading', { name: 'My reviews' })).toBeVisible();
    await expect(recusing.getByRole('link', { name: 'Queue Applicant 0001 % Needle' })).toHaveCount(
      0,
    );
    await recusing.goto(reviewPath);
    await expect(recusing.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();

    await lead.reload();
    await expect(openSlots).toHaveText('1 open screening slot');
    await management
      .getByRole('button', { name: `Revoke assignment for ${reviewerNames[1]}` })
      .click();
    await lead.getByRole('dialog').getByRole('button', { name: 'Confirm revocation' }).click();
    await expect(openSlots).toHaveText('2 open screening slots');
    await management.getByRole('button', { name: 'Preview screening assignments' }).click();
    const firstSlot = management.getByLabel('Reviewer for slot 1');
    const secondSlot = management.getByLabel('Reviewer for slot 2');
    await expect(firstSlot.getByRole('option', { name: reviewerNames[0] })).toHaveCount(0);
    await expect(firstSlot.getByRole('option', { name: reviewerNames[1] })).toHaveCount(0);
    await secondSlot.selectOption('');
    await firstSlot.selectOption({ label: reviewerNames[3] });
    await secondSlot.selectOption({ label: reviewerNames[4] });
    await management.getByRole('button', { name: 'Commit 2 assignments' }).click();
    await expect(openSlots).toHaveText('0 open screening slots');
    const activity = lead.getByRole('region', { name: 'Application activity' });
    await expect(activity.getByText('Screening reviewer recused', { exact: true })).toBeVisible();
    await expect(activity.getByText('Screening assignment revoked', { exact: true })).toBeVisible();
    await expect(activity.getByText('Screening reviewer assigned', { exact: true })).toHaveCount(2);

    await Promise.all([
      signIn(first, 'reviewer4@example.test', reviewPath),
      signIn(second, 'reviewer5@example.test', reviewPath),
    ]);
    await fillReview(first, 'FIRST_REPLACEMENT_EVIDENCE');
    await second.reload();
    await expect(second.getByText(/FIRST_REPLACEMENT_EVIDENCE/)).toHaveCount(0);
    await first.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(first.getByRole('heading', { name: 'Submitted review' })).toBeVisible();
    await expect(first.getByRole('button', { name: 'Recuse from review' })).toHaveCount(0);
    await second.reload();
    await expect(second.getByText(/FIRST_REPLACEMENT_EVIDENCE/).first()).toBeVisible();

    // The lead confirms from a view still showing the last reviewer as unfinished.
    await management
      .getByRole('button', { name: `Revoke assignment for ${reviewerNames[4]}` })
      .click();
    await fillReview(second, 'SECOND_REPLACEMENT_EVIDENCE');
    await second.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(second.getByRole('heading', { name: 'Submitted review' })).toBeVisible();
    await lead.getByRole('dialog').getByRole('button', { name: 'Confirm revocation' }).click();
    await expect(management.getByRole('alert')).toContainText('the review was already submitted');
    await lead.getByRole('button', { name: 'Reload application' }).click();
    const evidence = lead.locator('.discussion-column');
    await expect(evidence.getByText(/FIRST_REPLACEMENT_EVIDENCE/).first()).toBeVisible();
    await expect(evidence.getByText(/SECOND_REPLACEMENT_EVIDENCE/).first()).toBeVisible();
    await expect(management).toHaveCount(0);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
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
  await expect(page.getByLabel('Title', { exact: true })).toHaveCount(0);
  await page.getByText('Published cycle details', { exact: true }).click();
  await expect(page.getByRole('definition').filter({ hasText: /^fall-2026$/ })).toBeVisible();
  const deadline = page.getByLabel('Deadline (UTC)', { exact: true });
  const extended = new Date(Date.parse(`${await deadline.inputValue()}:00Z`) + 86400000)
    .toISOString()
    .slice(0, 16);
  await deadline.fill(extended);
  await page.getByRole('button', { name: 'Save cycle changes' }).click();
  await expect(page.getByText('Cycle saved.', { exact: true })).toBeVisible();
  await page.getByLabel('Public description').fill('A team building thoughtful campus tools.');
  await page.getByLabel('Contact email', { exact: true }).fill('recruitment@example.test');
  await page.getByRole('button', { name: 'Save public profile' }).click();
  await expect(page.getByText('Public profile saved.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(deadline).toHaveValue(extended);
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
  await page.getByRole('link', { name: 'Activity', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Organization activity' })).toBeVisible();
  const activity = page.getByRole('main').getByRole('list');
  await expect(activity.getByText('Cycle archived', { exact: true })).toBeVisible();
  await expect(activity.getByText('Cycle closed', { exact: true })).toBeVisible();
  await expect(activity.getByText('Organization profile changed', { exact: true })).toBeVisible();
  await expect(activity).not.toContainText('recruitment@example.test');
  await page.goto('/teams/lantern/fall-2026');
  await expect(page.getByText('Applications closed', { exact: true })).toBeVisible();

  await expect(page.getByRole('link', { name: 'recruitment@example.test' })).toBeVisible();
});

test('connected M2 journey configures, invites, assigns, replaces, reviews and discusses', async ({
  page,
  browser,
}) => {
  const slug = `studio-${randomUUID()}`;
  const organizationSlug = `m2-studio-${randomUUID()}`;
  const ownerEmail = `m2-owner-${randomUUID()}@example.test`;
  const path = `/teams/${organizationSlug}/${slug}`;
  const title = 'Studio recruitment';
  await signIn(page, ownerEmail, '/dashboard');
  // The documented one-time organization bootstrap is the only administrator step.
  execFileSync('pnpm', ['bootstrap', 'organization', organizationSlug, 'M2 Studio', ownerEmail]);
  await page.goto('/workspace');
  await expect(
    page.getByRole('heading', { name: 'No recruitment cycles available' }),
  ).toBeVisible();
  const organization = new URL(page.url()).searchParams.get('org')!;
  await page.getByRole('link', { name: 'Create a draft cycle' }).click();
  await page.getByLabel('Title', { exact: true }).fill(title);
  await page.getByLabel('Cycle slug').fill(slug);
  await page.getByLabel('Eligibility', { exact: true }).fill('Open to all Cornell students.');
  await page
    .getByLabel('Deadline (UTC)', { exact: true })
    .fill(new Date(Date.now() + 86400000 * 5).toISOString().slice(0, 16));
  await page.getByLabel('Identifier 1', { exact: true }).fill('studio');
  await page.getByLabel('Name 1', { exact: true }).fill('Studio');
  await page.getByRole('button', { name: 'Save and preview' }).click();
  await expect(page).toHaveURL(/cycle=[0-9a-f-]{36}&preview=1/);
  await page.getByRole('button', { name: 'Publish cycle' }).click();
  await expect(
    page.getByText(/Complete at least one question and one rubric criterion/),
  ).toBeVisible();
  const applicantContext = await browser.newContext();
  const applicant = await applicantContext.newPage();
  await applicant.goto(path);
  await expect(applicant.getByRole('heading', { name: 'Page unavailable' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to editing' }).click();

  for (const [index, label, type, optionLines] of [
    [1, 'Project title', 'short_text', ''],
    [2, 'Describe a change you made', 'long_text', ''],
    [3, 'Preferred studio time', 'single_select', 'Morning\nAfternoon'],
    [4, 'Techniques you tried', 'multi_select', 'Sketching\nModeling\nTesting'],
    [5, 'Portfolio URL', 'url', ''],
    [6, 'Remove this question', 'short_text', ''],
  ] as const) {
    await page.getByRole('button', { name: 'Add question' }).click();
    const question = page.getByRole('group', { name: `Question ${index}`, exact: true });
    await question.getByLabel('Question text').fill(label);
    await question.getByLabel('Question type').selectOption(type);
    if (optionLines) await question.getByLabel(/Options/).fill(optionLines);
    await question.getByLabel('Required question').check();
  }
  await page.getByRole('button', { name: 'Remove question 6' }).click();
  const firstQuestion = page.getByRole('group', { name: 'Question 1', exact: true });
  await firstQuestion.getByLabel('Character limit').fill('12');
  await firstQuestion.getByLabel('Help text (optional)').fill('Use a short, descriptive title.');
  await page.getByRole('button', { name: 'Move question 2 up' }).click();
  await expect(firstQuestion.getByLabel('Question text')).toHaveValue('Describe a change you made');

  await page.getByRole('button', { name: 'Add criterion' }).click();
  await page.getByLabel('Criterion name').fill('Iteration');
  await page
    .getByLabel('Criterion description')
    .fill('Look for an adjustment grounded in feedback.');
  for (const [value, label, description] of [
    [1, 'Limited evidence', 'Few details about the change.'],
    [2, 'Initial adjustment', 'Identifies a change.'],
    [3, 'Clear iteration', 'Explains how feedback shaped the change.'],
    [4, 'Strong iteration', 'Uses feedback to compare alternatives.'],
  ] as const) {
    await page.getByLabel(`Level ${value} label`, { exact: true }).fill(label);
    await page.getByLabel(`Level ${value} description`, { exact: true }).fill(description);
  }
  await page.getByRole('button', { name: 'Save and preview' }).click();
  await expect(page.getByRole('heading', { name: 'Preview and publish' })).toBeVisible();
  await page.getByText('Applicant form preview', { exact: true }).click();
  await page.getByRole('button', { name: 'Application answers', exact: false }).click();
  await expect(page.getByLabel('Describe a change you made')).toHaveJSProperty(
    'tagName',
    'TEXTAREA',
  );
  await expect(page.getByLabel('Project title')).toHaveAttribute('maxlength', '12');
  await expect(page.getByLabel('Preferred studio time')).toHaveJSProperty('tagName', 'SELECT');
  await expect(page.getByRole('checkbox', { name: 'Sketching' })).toBeVisible();
  await expect(page.getByLabel('Portfolio URL')).toHaveAttribute('type', 'url');
  const projectField = (await page.getByLabel('Project title').getAttribute('id'))!;
  await page.getByText('Reviewer rubric preview', { exact: true }).click();
  await page.getByLabel('Assessment', { exact: true }).selectOption('3');
  const levelGuide = page
    .getByRole('region', { name: 'Preview and publish' })
    .getByText('Explains how feedback shaped the change.', { exact: true });
  await expect(levelGuide).toBeHidden();
  await page.getByText('Rating guide', { exact: true }).click();
  await expect(levelGuide).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.getByRole('button', { name: 'Publish cycle' }).click();
  await expect(page.getByText('Cycle published. Applications are open.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'View public cycle' })).toHaveAttribute('href', path);
  await expect(page.getByLabel('Title', { exact: true })).toHaveCount(0);
  await page.getByText('Published cycle details', { exact: true }).click();
  await expect(page.getByRole('definition').filter({ hasText: slug })).toBeVisible();
  const cycle = new URL(page.url()).searchParams.get('cycle')!;
  const reviewerContexts = await Promise.all(Array.from({ length: 3 }, () => browser.newContext()));
  const reviewers = await Promise.all(reviewerContexts.map((context) => context.newPage()));
  await page.getByText('Menu', { exact: true }).click();
  await page.getByRole('link', { name: 'Staff', exact: true }).click();
  for (const [index, reviewer] of reviewers.entries()) {
    const email = `reviewer${index + 1}@example.test`;
    await page.getByLabel('Invitee email').fill(email);
    await page.getByRole('button', { name: 'Create invitation' }).click();
    await expect(
      page.getByRole('listitem').filter({ hasText: email }).getByText('reviewer · Pending'),
    ).toBeVisible();
    await reviewer.goto(await page.getByLabel('Invitation link').inputValue());
    await reviewer.getByRole('button', { name: 'Sign in to continue' }).click();
    await enterOtp(reviewer, email);
    await reviewer.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(reviewer).toHaveURL(`/workspace?org=${organization}&cycle=${cycle}&tab=reviews`);
  }
  await applicant.goto(path);
  await expect(applicant.getByRole('heading', { name: 'M2 Studio' })).toBeVisible();
  await expect(applicant.getByText(title, { exact: true })).toBeVisible();
  await expect(applicant.getByText('Applications open', { exact: true })).toBeVisible();
  expect(await applicant.content()).not.toContain('Strong iteration');
  const applicantName = 'Sam Studio';
  await signIn(applicant, `studio-${randomUUID()}@example.test`, `${path}/apply`);
  await applicant.getByRole('button', { name: 'Start application' }).click();
  await expect(applicant).toHaveURL(/\/applications\//);
  await applicant.getByLabel('Preferred name').fill(applicantName);
  await applicant.getByLabel('Graduation year').fill('2029');
  await applicant.getByRole('button', { name: 'Continue', exact: true }).click();
  await applicant.getByLabel('First preference').selectOption('studio');
  await applicant.getByRole('button', { name: 'Continue', exact: true }).click();
  expect(await applicant.locator('.answer-field > label').allTextContents()).toEqual([
    'Describe a change you made Required',
    'Project title Required',
    'Preferred studio time Required',
    'Techniques you tried Required',
    'Portfolio URL Required',
  ]);
  await expect(applicant.getByLabel('Project title')).toHaveAttribute('id', projectField);
  await applicant.getByLabel('Project title').fill('Paper model');
  await applicant
    .getByLabel('Describe a change you made')
    .fill('I measured feedback and rebuilt the base.');
  await applicant.getByLabel('Preferred studio time').selectOption('Afternoon');
  await applicant.getByLabel('Portfolio URL').fill('https:///invalid');
  await applicant.getByRole('button', { name: 'Review application' }).click();
  const errors = applicant.getByRole('alert').filter({ hasText: 'Please check these fields' });
  await expect(errors).toContainText('Enter a complete http or https URL.');
  await expect(errors).toContainText('Answer this required question.');
  await applicant.getByRole('checkbox', { name: 'Sketching' }).check();
  await applicant.getByRole('checkbox', { name: 'Modeling' }).check();
  await applicant.getByRole('checkbox', { name: 'Sketching' }).uncheck();
  await applicant.getByLabel('Portfolio URL').fill('https://example.test/paper-model');
  await applicant.getByRole('button', { name: 'Review application' }).click();
  await expect(applicant.getByRole('heading', { name: applicantName })).toBeVisible();
  await applicant.getByRole('button', { name: 'Submit application' }).click();
  await expect(applicant.getByRole('heading', { name: 'Your application is in' })).toBeVisible();
  await expect(applicant.getByText('Modeling', { exact: true })).toBeVisible();
  await expect(applicant.getByText('Afternoon', { exact: true })).toBeVisible();

  await page.goto(`/workspace?org=${organization}&cycle=${cycle}`);
  await page.getByRole('checkbox', { name: `Select ${applicantName} for screening` }).check();
  await page.getByRole('button', { name: 'Preview screening assignments' }).click();
  await page.getByLabel('Reviewer for slot 2').selectOption('');
  await page.getByLabel('Reviewer for slot 1').selectOption(id('reviewer:1'));
  await page.getByLabel('Reviewer for slot 2').selectOption(id('reviewer:2'));
  await page.getByRole('button', { name: 'Commit 2 assignments' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Committed 2 screening assignments.' }),
  ).toBeVisible();
  const [recusing, reviewer, replacement] = reviewers;
  await recusing.reload();
  await recusing.getByRole('link', { name: new RegExp(applicantName) }).click();
  await recusing.getByRole('button', { name: 'Recuse from review' }).click();
  await recusing.getByRole('dialog').getByRole('button', { name: 'Confirm recusal' }).click();
  await expect(recusing.getByRole('heading', { name: 'My reviews', exact: false })).toBeVisible();
  await expect(recusing.getByRole('link', { name: new RegExp(applicantName) })).toHaveCount(0);
  await page.getByRole('link', { name: new RegExp(applicantName) }).click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  const assignments = page.getByRole('region', { name: 'Manage screening assignments' });
  await expect(
    assignments.getByRole('status').filter({ hasText: /open screening slot/ }),
  ).toHaveText('1 open screening slot');
  await assignments.getByRole('button', { name: 'Preview screening assignments' }).click();
  await expect(
    assignments.getByLabel('Reviewer for slot 1').locator(`option[value="${id('reviewer:1')}"]`),
  ).toHaveCount(0);
  await assignments.getByLabel('Reviewer for slot 1').selectOption(id('reviewer:3'));
  await assignments.getByRole('button', { name: 'Commit 1 assignment' }).click();
  for (const [index, activeReviewer] of [reviewer, replacement].entries()) {
    await activeReviewer.reload();
    await activeReviewer.getByRole('link', { name: new RegExp(applicantName) }).click();
    await expect(
      activeReviewer
        .getByRole('region', { name: 'My review' })
        .getByRole('heading', { name: 'Iteration' }),
    ).toBeVisible();
    await expect(activeReviewer.getByText('Paper model', { exact: true })).toBeVisible();
    if (index === 1)
      await expect(activeReviewer.getByText(/M2_FIRST_INDEPENDENT_EVIDENCE/)).toBeVisible();
    await activeReviewer
      .getByLabel('Assessment', { exact: true })
      .selectOption('not_enough_evidence');
    await activeReviewer
      .getByLabel(/Supporting evidence/)
      .fill(
        index === 0
          ? 'M2_FIRST_INDEPENDENT_EVIDENCE: the result of the adjustment was unclear.'
          : 'The evidence describes a useful change, with limited detail about the result.',
      );
    await activeReviewer.getByLabel('Overall recommendation').selectOption('discuss');
    await activeReviewer.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(activeReviewer.getByRole('heading', { name: 'Submitted review' })).toBeVisible();
  }
  await page.reload();
  await expect(page.getByText(/M2_FIRST_INDEPENDENT_EVIDENCE/)).toBeVisible();
  await page
    .getByLabel('Add a comment')
    .fill('Both reviews suggest asking about the outcome of the prototype change.');
  await page.getByRole('button', { name: 'Post comment' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Comment posted.' })).toBeVisible();
  await applicant.reload();
  expect(await applicant.content()).not.toContain('M2_FIRST_INDEPENDENT_EVIDENCE');
  expect(await applicant.content()).not.toContain('Both reviews suggest asking');
  await Promise.all([
    applicantContext.close(),
    ...reviewerContexts.map((context) => context.close()),
  ]);
});

test('staff directory confirms revocation and another owner can restore an owner', async ({
  browser,
}) => {
  const [ownerContext, reviewerContext, backupContext] = await Promise.all([
    browser.newContext({ viewport: { width: 390, height: 844 } }),
    browser.newContext(),
    browser.newContext(),
  ]);
  const [owner, reviewer, backup] = await Promise.all([
    ownerContext.newPage(),
    reviewerContext.newPage(),
    backupContext.newPage(),
  ]);
  const directory = `/workspace/staff?org=${ORG}`;
  const app = id('application:152');
  const member = (page: Page, name: string | RegExp) =>
    page.getByRole('listitem').filter({
      has: page.getByRole('heading', { name }),
    });
  await Promise.all([
    signIn(owner, 'lead@example.test', `/workspace?org=${ORG}`),
    signIn(reviewer, 'reviewer8@example.test', `/review/${app}`),
  ]);
  await owner.getByText('Menu', { exact: true }).click();
  await owner.getByRole('link', { name: 'Staff', exact: true }).click();
  await expect(owner.getByRole('heading', { name: 'Staff directory' })).toBeVisible();
  expect(
    await owner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
  expect((await new AxeBuilder({ page: owner }).analyze()).violations).toEqual([]);

  const ownerRow = member(owner, /Ellis Morgan/);
  await expect(
    ownerRow.getByText('Assign another active owner before changing this membership.'),
  ).toBeVisible();
  await expect(ownerRow.getByRole('button', { name: 'Deactivate' })).toHaveCount(0);
  const reviewerRow = member(owner, reviewerNames[7]);
  await fillReview(reviewer, 'Saved before staff deactivation');
  await reviewerRow.locator('summary').click();
  await reviewerRow.getByRole('button', { name: 'Deactivate', exact: true }).click();
  await expect(
    reviewerRow.getByText(/immediately removes workspace access and revokes review assignments/),
  ).toBeVisible();
  await expect(reviewerRow.getByText('reviewer · Active')).toBeVisible();
  await reviewerRow.getByRole('button', { name: 'Confirm deactivation' }).click();
  await expect(reviewerRow.getByText('reviewer · Inactive')).toBeVisible();
  await reviewer.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(reviewer.getByText('Assignment unavailable', { exact: true })).toBeVisible();
  await reviewer.reload();
  await expect(reviewer.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  await reviewerRow.getByRole('button', { name: 'Reactivate' }).click();
  await expect(reviewerRow.getByText('reviewer · Active')).toBeVisible();
  await reviewer.reload();
  await expect(reviewer.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  await reviewer.goto(directory);
  await expect(reviewer.getByRole('heading', { name: 'Staff directory' })).toBeVisible();
  await expect(
    reviewer.getByRole('button', { name: /Deactivate|Reactivate|Save role/ }),
  ).toHaveCount(0);

  const backupRow = member(owner, reviewerNames[6]);
  await backupRow.locator('summary').click();
  await backupRow.getByRole('combobox').selectOption('owner');
  await backupRow.getByRole('button', { name: 'Save role' }).click();
  await expect(backupRow.getByText('owner · Active')).toBeVisible();
  await signIn(backup, 'reviewer7@example.test', directory);
  await ownerRow.locator('summary').click();
  await expect(ownerRow.getByText(/another owner can restore your owner access/)).toBeVisible();
  await ownerRow.getByRole('button', { name: 'Deactivate', exact: true }).click();
  await ownerRow.getByRole('button', { name: 'Confirm deactivation' }).click();
  await expect(owner).toHaveURL('/dashboard');
  await owner.goto(directory);
  await expect(owner.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  await backup.reload();
  const inactiveOwner = member(backup, 'Ellis Morgan');
  await expect(inactiveOwner.getByText('owner · Inactive')).toBeVisible();
  await inactiveOwner.locator('summary').click();
  await inactiveOwner.getByRole('button', { name: 'Reactivate' }).click();
  await expect(inactiveOwner.getByText('owner · Active')).toBeVisible();
  await owner.reload();
  await expect(owner.getByRole('heading', { name: 'Staff directory' })).toBeVisible();
  await Promise.all([ownerContext.close(), reviewerContext.close(), backupContext.close()]);
});

test('staff keeps the selected organization and cycle through queues and Back', async ({
  page,
  browser,
}) => {
  const archived = randomUUID();
  const closed = randomUUID();
  const unpublished = randomUUID();
  const emptyOrg = randomUUID();
  const reviewerOrg = randomUUID();
  const [currentApp, archivedApp, nextApp, lanternApp] = Array.from({ length: 4 }, randomUUID);
  const name = 'Shared Context Applicant';
  const owner = id('owner');
  const reviewer = id('reviewer:1');
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`insert into public.organizations(id,slug,name,description,contact_email)
        values(${emptyOrg},${`empty-${emptyOrg}`},'Empty Test Team','No recruitment cycles.','test@example.test')`;
      await tx`insert into public.organizations(id,slug,name,description,contact_email)
        values(${reviewerOrg},${`reviewer-${reviewerOrg}`},'Reviewer Only Team','No recruitment cycles.','test@example.test')`;
      await tx`insert into public.memberships(organization_id,user_id,role,display_name)
        values(${OTHER_ORG},${owner},'lead','Ellis Morgan'),
              (${emptyOrg},${owner},'owner','Ellis Morgan'),
              (${reviewerOrg},${owner},'reviewer','Ellis Morgan'),
              (${emptyOrg},${reviewer},'reviewer','Test Reviewer')`;
      for (const [cycle, title, state] of [
        [archived, 'Archived Tokyo cycle', 'archived'],
        [closed, 'Closed Tokyo cycle', 'closed'],
        [unpublished, 'Private Tokyo draft', 'draft'],
      ]) {
        await tx`insert into public.cycles(id,organization_id,slug,title,state,deadline,timezone,eligibility,subteams,form_definition)
          select ${cycle},organization_id,${cycle},${title},${state},'2028-06-30T23:30:00Z','Asia/Tokyo',eligibility,subteams,form_definition
          from public.cycles where id=${CYCLE}`;
      }
      await tx`insert into public.cycle_rubrics(cycle_id,definition)
        select ${archived},definition from public.cycle_rubrics where cycle_id=${CYCLE}`;
      for (const [app, org, cycle, applicant, preferredName] of [
        [currentApp, ORG, CYCLE, 0, name],
        [archivedApp, ORG, archived, 1, name],
        [nextApp, ORG, archived, 2, 'Shared Context Second'],
        [lanternApp, OTHER_ORG, OTHER_CYCLE, 2, name],
      ] as const) {
        const user = applicant ? `applicant:${applicant}` : 'other-owner';
        const snapshot = {
          ...draft(applicant || 1),
          preferred_name: preferredName,
          email: applicant ? `applicant${applicant}@example.test` : 'other-lead@example.test',
          subteams,
          form_definition: questions,
          attachments: [],
        };
        await tx`insert into public.applications(id,organization_id,cycle_id,applicant_id,lifecycle,snapshot,submitted_at)
          values(${app},${org},${cycle},${id(user)},'submitted',${tx.json(snapshot)},'2028-06-01T23:15:00Z')`;
        await tx`insert into public.application_workflow(application_id,organization_id) values(${app},${org})`;
      }
      await tx`insert into public.review_assignments(organization_id,application_id,reviewer_id)
        values(${ORG},${archivedApp},${owner}),(${ORG},${nextApp},${owner})`;
    });
  } finally {
    await sql.end();
  }

  const workspace = (org: string, cycle: string) => `/workspace?org=${org}&cycle=${cycle}`;
  const pickOrg = page.getByRole('combobox', { name: 'Organization', exact: true });
  const pickCycle = page.getByRole('combobox', { name: 'Recruitment cycle', exact: true });
  const rowLink = page.getByRole('table').getByRole('link', { name: new RegExp(name) });
  await signIn(page, 'lead@example.test', workspace(ORG, CYCLE));
  await expect(pickOrg).toHaveValue(ORG);
  await expect(rowLink).toHaveAttribute('href', new RegExp(`/review/${currentApp}\\?`));
  await pickOrg.selectOption(OTHER_ORG);
  await expect(page).toHaveURL(workspace(OTHER_ORG, OTHER_CYCLE));
  await expect(rowLink).toHaveAttribute('href', new RegExp(`/review/${lanternApp}\\?`));
  await page.goBack();
  await expect(page).toHaveURL(workspace(ORG, CYCLE));

  await pickCycle.selectOption(archived);
  await expect(page).toHaveURL(workspace(ORG, archived));
  await expect(page.getByText('Deadline Jul 1, 2028, 8:30 AM GMT+9')).toBeVisible();
  await expect(rowLink.locator('../..')).toContainText('Jun 2, 2028, 8:15 AM GMT+9');
  await page.getByRole('link', { name: 'Staff', exact: true }).click();
  await expect(page).toHaveURL(`/workspace/staff?org=${ORG}&cycle=${archived}`);
  await page.getByRole('link', { name: 'Applications', exact: true }).click();
  await expect(page).toHaveURL(workspace(ORG, archived));
  await page.getByRole('link', { name: 'My reviews', exact: true }).click();
  await expect(page).toHaveURL(`${workspace(ORG, archived)}&tab=reviews`);
  await expect(page.getByRole('heading', { name: /^My reviews/ })).toBeVisible();
  const search = page.getByRole('textbox', { name: 'Search applicants' });
  await search.pressSequentially('Shared Context');
  await page.getByRole('combobox', { name: 'Sort applications' }).selectOption('name');
  const filtered = `${workspace(ORG, archived)}&tab=reviews&q=Shared+Context&sort=name`;
  await expect(page).toHaveURL(filtered);
  await rowLink.click();
  const detail = (app: string) =>
    `/review/${app}?org=${ORG}&cycle=${archived}&from=${encodeURIComponent(filtered)}`;
  await expect(page).toHaveURL(detail(archivedApp));
  await expect(page.getByText('Submitted Jun 2, 2028, 8:15 AM GMT+9')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(filtered);
  await expect(search).toHaveValue('Shared Context');
  await page.getByRole('link', { name: 'Continue reviewing' }).click();
  await page.getByRole('button', { name: 'Next applicant' }).click();
  await expect(page).toHaveURL(detail(nextApp));
  await page.getByRole('button', { name: 'Back to my reviews' }).click();
  await expect(page).toHaveURL(filtered);
  await expect(rowLink).toBeVisible();

  await pickCycle.selectOption(closed);
  await expect(page).toHaveURL(`${workspace(ORG, closed)}&tab=reviews`);
  await expect(page.getByRole('link', { name: 'View applications for this cycle' })).toBeVisible();
  await pickCycle.selectOption(unpublished);
  await page.getByRole('link', { name: 'Edit or publish draft' }).click();
  await expect(page).toHaveURL(`/workspace/cycles?org=${ORG}&cycle=${unpublished}`);
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Private Tokyo draft');
  await pickOrg.selectOption(emptyOrg);
  await expect(page).toHaveURL(`/workspace/cycles?org=${emptyOrg}`);
  await expect(page.getByRole('link', { name: 'Create draft', exact: true })).toHaveAttribute(
    'href',
    `/workspace/cycles?org=${emptyOrg}&cycle=new`,
  );
  await page.getByRole('link', { name: 'Applications', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Create a draft cycle' })).toHaveAttribute(
    'href',
    `/workspace/cycles?org=${emptyOrg}&cycle=new`,
  );
  await page.getByRole('link', { name: 'Cycles & profile' }).click();
  await pickOrg.selectOption(reviewerOrg);
  await expect(page).toHaveURL(`/workspace?org=${reviewerOrg}&tab=reviews`);
  await expect(page.getByRole('link', { name: 'Cycles & profile' })).toHaveCount(0);
  await expect(
    page.getByText('Ask your team lead when the next recruitment cycle will open.'),
  ).toBeVisible();

  for (const path of [
    workspace(ORG, OTHER_CYCLE),
    workspace(ORG, randomUUID()),
    `${workspace(ORG, archived)}&cycle=${CYCLE}`,
    `/review/${archivedApp}?org=${ORG}&cycle=${CYCLE}`,
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  }

  const reviewerPage = await browser.newPage();
  await signIn(reviewerPage, 'reviewer1@example.test', workspace(ORG, unpublished));
  await expect(reviewerPage.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  await reviewerPage.goto(workspace(OTHER_ORG, OTHER_CYCLE));
  await expect(reviewerPage.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  await reviewerPage.goto(workspace(ORG, archived));
  await expect(
    reviewerPage.getByText('Ask your team lead about review assignments.'),
  ).toBeVisible();
  await reviewerPage.goto(`/workspace?org=${emptyOrg}`);
  await expect(
    reviewerPage.getByText('Ask your team lead when the next recruitment cycle will open.'),
  ).toBeVisible();
  await reviewerPage.close();

  const applicant = await browser.newPage();
  await signIn(applicant, 'applicant1@example.test', `/applications/${archivedApp}`);
  await expect(applicant.getByText(/Submitted Jun 2, 2028, 8:15 AM GMT\+9/)).toBeVisible();
  await applicant.close();
});

test('deep queue pages retain filters and navigate across page boundaries', async ({ page }) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  let cycle: string;
  let directId: string;
  try {
    [cycle] = await createQueueCycles(sql, [1052]);
    const [direct] = await sql<{ id: string }[]>`
      select id from public.applications where cycle_id = ${cycle}
      and snapshot->>'preferred_name' = 'Queue Applicant 1001'`;
    directId = direct.id;
  } finally {
    await sql.end();
  }
  const workspace = `/workspace?org=${ORG}&cycle=${cycle}`;
  await signIn(page, 'lead@example.test', workspace);

  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByRole('combobox', { name: 'Filter by subteam' }).selectOption('build');
  await expect(page.getByText('1–50 of 526 applications')).toBeVisible();
  await page.getByRole('combobox', { name: 'Filter by reviewer' }).selectOption(id('reviewer:1'));
  const query = page.getByRole('textbox', { name: 'Search applicants' });
  await query.fill('% needle');
  await expect(page.getByText('1–1 of 1 applications')).toBeVisible();
  const rows = page.getByRole('table').locator('tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Queue Applicant 1051 % Needle');

  const filtered = `${workspace}&subteam=build&reviewer=${id('reviewer:1')}&sort=name`;
  await page.goto(`${filtered}&page=10`);
  await expect(page.getByText('451–500 of 526 applications')).toBeVisible();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page).toHaveURL(`${filtered}&page=11`);
  await expect(page.getByText('501–526 of 526 applications')).toBeVisible();
  await expect(rows).toHaveCount(26);

  await rows
    .first()
    .getByRole('link', { name: /Queue Applicant 1001/ })
    .click();
  await expect(page.locator('.queue-navigation')).toContainText('501 of 526');
  await expect(page.locator('.rail-list button')).toHaveCount(26);
  await page.getByRole('button', { name: 'Previous applicant' }).click();
  await expect(page.locator('.queue-navigation')).toContainText('500 of 526');
  await expect(page.locator('.rail-list button')).toHaveCount(50);
  await page.getByRole('button', { name: 'Next applicant' }).click();
  await expect(page).toHaveURL(new RegExp(`/review/${directId}\\?`));
  await page.getByRole('button', { name: 'Back to applications' }).click();
  await expect(page).toHaveURL(`${filtered}&page=11`);
  await expect(rows).toHaveCount(26);

  await page.goto(`/review/${directId}`);
  await expect(page.getByRole('button', { name: 'Previous applicant' })).toBeEnabled();
  await page.getByRole('button', { name: 'Back to applications' }).click();
  await expect(page).toHaveURL(`${workspace}&page=2`);
});

test('OTP verification shares a budget across browser sessions and recovers after it expires', async ({
  page,
  browser,
}) => {
  const email = `otp-limit-${randomUUID()}@example.test`;
  const sql = postgres(process.env.DATABASE_URL!);
  const second = await browser.newContext({
    extraHTTPHeaders: { 'X-Forwarded-For': '192.0.2.60', 'Sb-Forwarded-For': '192.0.2.61' },
  });
  try {
    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: 'Email me a code' }).click();
    const code = await inboxCode(email);
    const verify = page.getByRole('button', { name: 'Verify and continue' });
    await page.getByLabel('Six-digit code').fill(code === '000000' ? '000001' : '000000');
    await verify.click();
    const invalid = page.getByRole('alert').filter({ hasText: 'invalid or expired' });
    await expect(invalid).toBeVisible();

    const other = await second.newPage();
    await other.goto('/sign-in');
    await other.getByLabel('Email address').fill(email.toUpperCase());
    // Let the provider's local resend cooldown expire before opening the second form.
    const [{ cooldown }] = await sql`select greatest(
        0, ceil(1000 * extract(epoch from confirmation_sent_at + interval '1 second' - now()))
      )::int as cooldown from auth.users where email = ${email}`;
    if (cooldown) await new Promise((resolve) => setTimeout(resolve, cooldown + 100));
    const since = Date.now();
    await other.getByRole('button', { name: 'Email me a code' }).click();
    await expect(other.getByLabel('Six-digit code')).toBeVisible();
    const nextCode = await inboxCode(email, since);
    await other.getByLabel('Six-digit code').fill(nextCode);

    // Advance the fixture to the last attempt and shorten the remaining window.
    const updated = await sql`update private.rate_limit_buckets set used = 9,
      expires_at = clock_timestamp() + interval '5 seconds'
      where operation = 'otp_verify' and subject = (
        select extensions.hmac(convert_to(${email}, 'UTF8'), secret, 'sha256')
        from private.otp_rate_key
      )`;
    expect(updated.count).toBe(1);
    await page.getByLabel('Six-digit code').fill(nextCode === '000000' ? '000001' : '000000');
    await verify.click();
    await expect(invalid).toBeVisible();
    await other.getByRole('button', { name: 'Verify and continue' }).click();
    await expect(
      other.getByRole('alert').filter({ hasText: /Try again in \d+ seconds?\./ }),
    ).toBeVisible();
    await expect(other.getByLabel('Six-digit code')).toHaveValue(nextCode);
    await expect
      .poll(async () => {
        const [bucket] = await sql`select expires_at <= now() as expired
        from private.rate_limit_buckets where operation = 'otp_verify' and subject = (
          select extensions.hmac(convert_to(${email}, 'UTF8'), secret, 'sha256')
          from private.otp_rate_key
        )`;
        return bucket?.expired ?? true;
      })
      .toBe(true);
    await other.getByRole('button', { name: 'Verify and continue' }).click();
    await expect(other).toHaveURL('/dashboard');
  } finally {
    await second.close();
    await sql.end();
  }
});

test('throttled autosave keeps typing and saves the latest text after the cooldown', async ({
  page,
}) => {
  const sql = postgres(process.env.DATABASE_URL!);
  try {
    await signIn(
      page,
      `save-limit-${randomUUID()}@example.test`,
      '/teams/fieldwork/fall-2026/apply',
    );
    await page.getByRole('button', { name: 'Start application' }).click();
    await expect(page).toHaveURL(/\/applications\//);
    const application = new URL(page.url()).pathname.split('/').at(-1)!;
    const name = page.getByLabel('Preferred name');
    const status = page.locator('.save-status');
    await name.fill('Saved first');
    await expect(status).toContainText('Saved at');

    const updated = await sql`update private.rate_limit_buckets b set used = 40,
      expires_at = clock_timestamp() + interval '5 seconds'
      from public.applications a where a.id = ${application} and b.operation = 'application_autosave'
        and b.subject = sha256(convert_to(a.applicant_id::text, 'UTF8'))`;
    expect(updated.count).toBe(1);
    await name.fill('Typed during cooldown');
    await expect(status).toContainText(/Changes waiting to save\. Retrying in \d+ seconds?\./);
    await name.pressSequentially(' with more text', { delay: 30 });
    await expect(status).toContainText('Changes waiting to save');
    const [{ preferred_name }] = await sql`select draft->>'preferred_name' as preferred_name
      from public.applications where id = ${application}`;
    expect(preferred_name).toBe('Saved first');

    await expect(status).toContainText('Saved at');
    await page.reload();
    await expect(name).toHaveValue('Typed during cooldown with more text');
  } finally {
    await sql.end();
  }
});
