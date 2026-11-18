import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import postgres from 'postgres';
import { draft, questions, rubric, subteams } from '../../scripts/fixtures';
import { inboxCode, localOnly, login } from '../auth';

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

test('applicant runs C++ and the interviewer evaluates the submitted version', async ({
  page: applicant,
  browser,
}, testInfo) => {
  localOnly();
  const reviewer = await browser.newPage();
  const org = randomUUID(),
    cycle = randomUUID(),
    question = randomUUID();
  const coding = randomUUID(),
    plain = randomUUID(),
    assignment = randomUUID();
  const address = (role: string) => `coding-${role}-${org}@example.test`;
  const note = 'Evaluator-only reasoning note';
  const privateInput = '1782941',
    privateOutput = '3565882';
  const wrong = '#include <iostream>\nint main() { std::cout << 0; }';
  const broken = '#include <iostream>\nint main() { return missing_name; }';
  const correct = '#include <iostream>\nint main() { int n; std::cin >> n; std::cout << 2 * n; }';
  const sql = postgres(process.env.DATABASE_URL!);
  try {
    const [otherApplicant] = await Promise.all([
      login(address('other')),
      signIn(applicant, address('applicant')),
      signIn(reviewer, address('reviewer')),
    ]);
    await sql.begin(async (tx) => {
      const [candidate] = await tx`select id from auth.users where email=${address('applicant')}`;
      const [interviewer] = await tx`select id from auth.users where email=${address('reviewer')}`;
      await tx`insert into public.organizations(id,slug,name,description,contact_email)
        values(${org},${org},'Coding interview team','Test','test@example.test')`;
      await tx`insert into public.memberships(organization_id,user_id,role,display_name)
        values(${org},${interviewer.id},'reviewer','Interviewer')`;
      await tx`insert into public.cycles(id,organization_id,slug,title,state,deadline,eligibility,subteams,form_definition)
        values(${cycle},${org},'coding','Coding cycle','open',now()+interval '1 day','All students',${tx.json(subteams)},${tx.json(questions)})`;
      await tx`insert into public.cycle_rubrics(cycle_id,definition) values(${cycle},${tx.json(rubric)})`;
      await tx`insert into public.interview_rubrics(cycle_id,definition) values(${cycle},${tx.json(rubric.slice(0, 1))})`;
      for (const [app, user, interview] of [
        [coding, candidate.id, assignment],
        [plain, otherApplicant.user.id, randomUUID()],
      ]) {
        const snapshot = {
          ...draft(),
          email: app === coding ? address('applicant') : address('other'),
          subteams,
          form_definition: questions,
          attachments: [],
        };
        await tx`insert into public.applications(id,organization_id,cycle_id,applicant_id,lifecycle,snapshot,submitted_at)
          values(${app},${org},${cycle},${user},'submitted',${tx.json(snapshot)},now())`;
        await tx`insert into public.application_workflow(application_id,organization_id,stage)
          values(${app},${org},'interview')`;
        await tx`insert into public.interview_assignments(id,organization_id,application_id,interviewer_id)
          values(${interview},${org},${app},${interviewer.id})`;
      }
      await tx`insert into public.coding_questions(id,organization_id,revision,title,prompt,input_format,output_format,examples,private_cases)
        values(${question},${org},2,'Double the number','Print twice the input.','One integer.','One integer.',
          ${tx.json([{ input: '3', output: '6' }])},${tx.json([{ input: privateInput, output: privateOutput }])})`;
    });
    const review = (app: string) => `/review/${app}?org=${org}&cycle=${cycle}`;
    await reviewer.goto(review(coding));
    await reviewer.getByText('Add a coding question', { exact: true }).click();
    await reviewer.getByLabel('Question', { exact: true }).selectOption(question);
    await reviewer.getByRole('button', { name: 'Assign version 2' }).click();
    const evidence = reviewer.getByRole('region', { name: 'Submitted code' });
    await expect(evidence.getByText('No submissions yet.')).toBeVisible();
    const evaluation = reviewer.getByRole('form', { name: 'Interview evaluation' });
    await evaluation.getByLabel(/Supporting evidence/).fill(note);
    await evaluation.getByRole('button', { name: 'Save interview draft' }).click();
    await expect(reviewer.getByText('Draft saved.', { exact: true })).toBeVisible();

    // This attempt belonged to a disconnected worker. Its lease can expire without disrupting other tests.
    await sql`insert into private.coding_runs(assignment_id,worker_id,mode,source,expires_at)
      values(${assignment},${randomUUID()},'examples',${wrong},now()-interval '1 second')`;
    await applicant.goto(`/applications/${coding}`);
    await applicant.getByRole('link', { name: 'Open coding workspace' }).click();
    await expect(applicant.getByRole('heading', { name: 'Double the number' })).toBeVisible();
    const source = applicant.getByRole('textbox', { name: 'Source code' });
    const results = applicant.getByRole('region', { name: 'Results' });
    const run = applicant.getByRole('button', { name: 'Run examples' });
    const submit = applicant.getByRole('button', { name: 'Submit solution' });
    await expect(source).toHaveValue(wrong);
    await expect(results.getByRole('status')).toHaveText('Example run · Runner unavailable');
    await source.focus();
    await applicant.keyboard.press('Tab');
    await expect(run).toBeFocused();
    await run.press('Enter');
    await expect(results.getByRole('status')).toHaveText('Example run · Wrong answer', {
      timeout: 30000,
    });
    await expect(results.getByText('Actual output')).toBeVisible();
    await expect(results.locator('pre')).toHaveText(['6', '0']);
    await expect(source).toHaveValue(wrong);
    await evidence.getByRole('button', { name: 'Refresh latest' }).click();
    await expect(evidence.getByText('No submissions yet.')).toBeVisible();

    await source.fill('#include <unistd.h>\nint main() { sleep(10); }');
    await run.click();
    await source.fill(broken);
    await expect(results.getByRole('status')).toHaveText('Example run · Time limit exceeded', {
      timeout: 30000,
    });
    await expect(source).toHaveValue(broken);
    await expect(results.getByText('This result is for an earlier edit.')).toBeVisible();
    await submit.click();
    await expect(results.getByRole('status')).toHaveText('Submission · Compilation error', {
      timeout: 30000,
    });
    await expect(results.locator('pre')).toContainText('missing_name');
    await expect(source).toHaveValue(broken);
    await source.fill(correct);
    await submit.click();
    await expect(results.getByRole('status')).toHaveText('Submission · Passed', { timeout: 30000 });
    await expect(results.getByText('Private case 1')).toBeVisible();
    await expect(source).toHaveValue(correct);
    await results.getByText('Compare output').click();
    await expect(results.locator('pre')).toHaveText(['6', '6']);
    for (const text of [privateInput, privateOutput, note])
      expect(await applicant.content()).not.toContain(text);
    const [latest] =
      await sql`select id from private.coding_runs where assignment_id=${assignment} and mode='submit' order by created_at desc limit 1`;
    const outsider = await otherApplicant.client.rpc('read_coding_run', { p_id: latest.id });
    expect(outsider.error).toBeNull();
    expect(outsider.data).toEqual([]);
    const reload = await applicant.reload();
    for (const text of [privateInput, privateOutput, note])
      expect(await reload!.text()).not.toContain(text);
    await expect(source).toHaveValue(correct);
    for (const width of [1440, 390]) {
      await applicant.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      expect(
        await applicant.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBe(true);
      expect(
        (await new AxeBuilder({ page: applicant }).include('main').analyze()).violations,
      ).toEqual([]);
      await applicant.screenshot({
        path: testInfo.outputPath(`coding-workspace-${width}.png`),
        fullPage: true,
      });
    }

    await evidence.getByRole('button', { name: 'Refresh latest' }).click();
    await expect(evidence.getByRole('status')).toHaveText('Submission · Passed');
    await expect(evidence.getByText(/^Version 2/)).toBeVisible();
    await evidence.getByText('View submitted C++20 source', { exact: true }).click();
    await expect(evidence.locator('.coding-assignment pre')).toHaveText(correct);
    await evidence.getByRole('button', { name: 'Older submission' }).click();
    await expect(evidence.getByRole('status')).toHaveText('Submission · Compilation error');
    await expect(evidence.locator('.coding-assignment pre')).toHaveText(broken);
    await evidence.getByRole('button', { name: 'Newer submission' }).click();
    await expect(evidence.locator('.coding-assignment pre')).toHaveText(correct);
    await expect(evaluation.getByLabel(/Supporting evidence/)).toHaveValue(note);
    await evaluation.getByLabel('Assessment', { exact: true }).selectOption('3');
    await evaluation.getByLabel('Interview recommendation').selectOption('advance');
    await evaluation.getByRole('button', { name: 'Submit interview evaluation' }).click();
    await expect(reviewer.getByRole('heading', { name: 'Submitted evaluation' })).toBeVisible();
    await run.click();
    await expect(results.getByRole('alert')).toHaveText('Interview unavailable');
    await expect(source).toHaveValue(correct);
    await applicant.reload();
    await expect(applicant.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
    await applicant.goto(review(coding));
    await expect(applicant.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
    await reviewer.goto(`/applications/${coding}/coding`);
    await expect(reviewer.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
    await reviewer.goto(review(coding));
    await expect(evidence.getByRole('status')).toHaveText('Submission · Passed');

    await reviewer.goto(review(plain));
    await expect(evidence).toHaveCount(0);
    await evaluation.getByLabel('Assessment', { exact: true }).selectOption('3');
    await evaluation.getByLabel('Interview recommendation').selectOption('advance');
    await evaluation.getByRole('button', { name: 'Submit interview evaluation' }).click();
    await expect(reviewer.getByRole('heading', { name: 'Submitted evaluation' })).toBeVisible();
  } finally {
    await reviewer.close();
    await sql.end();
  }
});
