import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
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

test('applicant runs each offered language and the interviewer reviews the submitted versions', async ({
  page: applicant,
  browser,
  request,
}, testInfo) => {
  test.setTimeout(240000);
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
    await applicant.goto('/dashboard');
    await expect(applicant.getByRole('link', { name: /Coding cycle/ })).toContainText(
      'Interview open',
    );
    await expect(applicant.getByRole('link', { name: 'Team workspace' })).toHaveCount(0);
    await applicant.getByRole('link', { name: 'Enter interview room' }).click();
    await expect(
      applicant.getByText('Waiting for your interviewer to release a question.'),
    ).toBeVisible();
    expect(await applicant.content()).not.toContain('Double the number');
    await expect(reviewer.getByText('Applicant has joined the room')).toBeVisible();
    const roomUrl = `/api/applications/${coding}/interview-room`;
    const waiting = await applicant.request.get(roomUrl);
    expect(waiting.headers()['cache-control']).toContain('no-store');
    expect(await waiting.json()).toEqual({ version: assignment });
    expect((await request.get(roomUrl)).status()).toBe(401);
    expect((await applicant.request.get(`${roomUrl}?view=staff`)).status()).toBe(404);
    expect(
      (await applicant.request.get(`/api/applications/${plain}/interview-room`)).status(),
    ).toBe(404);
    const evidence = reviewer
      .getByRole('region', { name: 'Double the number', exact: true })
      .getByRole('region', { name: 'Submitted code' });

    const evaluation = reviewer.getByRole('form', { name: 'Interview evaluation' });
    await evaluation.getByLabel(/Supporting evidence/).fill(note);
    await evaluation.getByRole('button', { name: 'Save interview draft' }).click();
    await expect(reviewer.getByText('Draft saved.', { exact: true })).toBeVisible();

    // This attempt belonged to a disconnected worker. Its lease can expire without disrupting other tests.
    await sql`insert into private.coding_runs(assignment_id,question_id,worker_id,mode,source,expires_at)
      values(${assignment},${question},${randomUUID()},'examples',${wrong},now()-interval '1 second')`;
    await reviewer.getByRole('button', { name: 'Release question' }).click();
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
    const statusRead = applicant.waitForResponse(
      (r) =>
        r.request().method() === 'GET' && new URL(r.url()).pathname.startsWith('/api/coding-runs/'),
    );
    await run.press('Enter');
    const status = await statusRead;
    expect(status.status()).toBe(200);
    expect(status.headers()['cache-control']).toContain('no-store');
    expect(Object.keys(await status.json()).sort()).toEqual(['result', 'status']);
    expect((await reviewer.request.get(status.url())).status()).toBe(404);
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

    // Prepare a second question from a copied LeetCode description while the first is open.
    await reviewer.getByText('Add a coding question', { exact: true }).click();
    await reviewer.getByLabel('Question', { exact: true }).selectOption('new');
    await reviewer.getByText('Import from LeetCode', { exact: true }).click();
    const stub = 'class Solution { public: int sum(vector<int>& nums) { return 0; } };';
    const python = 'class Solution:\n    def sum(self, nums: List[int]) -> int:\n        return 0';
    const java = 'class Solution { public int sum(int[] nums) { return 0; } }';
    await reviewer.getByLabel('Question file').setInputFiles({
      name: 'pair.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          data: {
            question: {
              title: 'Sum a pair',
              content:
                '<p>Return the sum.</p><p>Example 1:</p><pre>Input: nums = [4,8]\nOutput: 12</pre>',
              codeSnippets: [
                { langSlug: 'cpp', code: stub },
                { langSlug: 'python3', code: python },
                { langSlug: 'java', code: java },
              ],
              exampleTestcaseList: ['[4,8]'],
              private_cases: [{ input: '[[10399,2]]', output: '10401' }],
            },
          },
        }),
      ),
    });
    await reviewer.getByRole('button', { name: 'Import into editor' }).click();
    await expect(reviewer.getByLabel('C++20 starter code')).toHaveValue(stub);
    await expect(reviewer.getByLabel('Python 3 starter code')).toHaveValue(python);
    await expect(reviewer.getByLabel('Java starter code')).toHaveValue(java);
    await reviewer.getByRole('button', { name: 'Save and assign question' }).click();
    const second = reviewer.getByRole('region', { name: 'Sum a pair', exact: true });
    await expect(second.getByRole('button', { name: 'Release question' })).toBeVisible();
    expect(await applicant.content()).not.toContain('Sum a pair');
    await source.fill(correct + '\n// local draft');
    await second.getByRole('button', { name: 'Release question' }).click();
    const navigation = applicant.getByRole('navigation', { name: 'Released questions' });
    await navigation.getByRole('link', { name: 'Sum a pair' }).click();
    const language = applicant.getByRole('combobox', { name: 'Language', exact: true });
    const secondEvidence = second.getByRole('region', { name: 'Submitted code' });
    const offline = applicant.getByText('Work offline', { exact: true });
    const cppDraft = stub.replace('return 0', 'return nums[0] + nums[1]') + '\n// edited on laptop';
    const submittedSources = new Map<string, string>();
    for (const [id, name, starter, filename] of [
      ['cpp', 'C++20', stub, 'solution.cpp'],
      ['python3', 'Python 3', python, 'solution.py'],
      ['java', 'Java', java, 'Solution.java'],
    ]) {
      await language.selectOption(id);
      await expect(source).toHaveValue(starter);
      await run.click();
      await expect(results.getByRole('status')).toHaveText('Example run · Wrong answer', {
        timeout: 30000,
      });
      const solved = starter.replace('return 0', 'return nums[0] + nums[1]');
      if (id === 'cpp') {
        await applicant.context().setOffline(true);
        await source.fill(solved);
        await expect(submit).toBeDisabled();
        await applicant.context().setOffline(false);
        await applicant.reload();
      } else {
        await source.fill(solved);
        await language.selectOption('cpp');
        await expect(source).toHaveValue(cppDraft);
        await language.selectOption(id);
      }
      await expect(source).toHaveValue(solved);
      if (!(await offline.evaluate((summary) => summary.closest('details')!.open)))
        await offline.click();
      const download = applicant.waitForEvent('download');
      await applicant.getByRole('button', { name: 'Download offline kit' }).click();
      const archive = unzipSync(readFileSync((await (await download).path())!));
      expect(Buffer.from(archive['examples.json']).toString()).not.toContain('10399');
      const folder = mkdtempSync(join(tmpdir(), 'interviewflow-examples-'));
      const offlineSource = solved + (id === 'python3' ? '\n#' : '\n//') + ' edited on laptop';
      submittedSources.set(id, offlineSource);
      try {
        for (const [file, bytes] of Object.entries(archive))
          writeFileSync(join(folder, file), bytes);
        expect(readFileSync(join(folder, filename), 'utf8')).toBe(solved);
        writeFileSync(join(folder, filename), offlineSource);
        expect(
          execFileSync(process.execPath, [join(folder, 'check.mjs')], { encoding: 'utf8' }),
        ).toContain('Example 1 passed');
        const chooser = applicant.waitForEvent('filechooser');
        await applicant.getByRole('button', { name: /Load .* file/ }).click();
        await (await chooser).setFiles(join(folder, filename));
        await expect(source).toHaveValue(offlineSource);
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
      await submit.click();
      await expect(results.getByRole('status')).toHaveText('Submission · Passed', {
        timeout: 30000,
      });
      await expect(results.getByText('Private case 1')).toBeVisible();
      expect(await applicant.content()).not.toContain('10399');
      await secondEvidence.getByRole('button', { name: 'Refresh latest' }).click();
      await expect(secondEvidence.getByText(`View submitted ${name} source`)).toBeVisible();
      await expect(secondEvidence.locator('.coding-assignment pre')).toHaveText(offlineSource);
    }
    const freshEditor = await browser.newPage({
      storageState: { cookies: await applicant.context().cookies(), origins: [] },
    });
    try {
      await freshEditor.goto(applicant.url());
      const restoredLanguage = freshEditor.getByRole('combobox', { name: 'Language', exact: true });
      await expect(restoredLanguage).toHaveValue('java');
      for (const [id, submitted] of submittedSources) {
        await restoredLanguage.selectOption(id);
        await expect(freshEditor.getByRole('textbox', { name: 'Source code' })).toHaveValue(
          submitted,
        );
      }
    } finally {
      await freshEditor.close();
    }
    await navigation.getByRole('link', { name: 'Double the number' }).click();
    await expect(source).toHaveValue(correct + '\n// local draft');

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
    expect((await applicant.request.get(roomUrl)).status()).toBe(404);
    expect((await applicant.request.get(status.url())).status()).toBe(404);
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
