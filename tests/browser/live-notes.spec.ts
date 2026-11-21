import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import postgres from 'postgres';
import { draft, questions, rubric, subteams } from '../../scripts/fixtures';
import { localOnly } from '../auth';
import { signIn } from './sign-in';

test('live spoken notes reach authorized staff during typing and freeze with the evaluation', async ({
  page: interviewer,
  browser,
}) => {
  localOnly();
  const viewer = await browser.newPage();
  const applicant = await browser.newPage();
  const org = randomUUID(),
    cycle = randomUUID(),
    app = randomUUID(),
    assignment = randomUUID();
  const email = (role: string) => `notes-${role}-${org}@example.test`;
  const first = 'Describe your project.';
  const second = 'What would you change?';
  const label = (prompt: string) => `Notes for ${prompt}`;
  const review = `/review/${app}?org=${org}&cycle=${cycle}`;
  const sql = postgres(process.env.DATABASE_URL!);
  try {
    await Promise.all([
      signIn(interviewer, email('interviewer')),
      signIn(viewer, email('lead')),
      signIn(applicant, email('applicant')),
    ]);
    await sql.begin(async (tx) => {
      await tx`insert into public.organizations(id,slug,name,description,contact_email)
        values(${org},${org},'Live notes team','Test',${email('lead')})`;
      for (const [address, role] of [
        [email('interviewer'), 'reviewer'],
        [email('lead'), 'lead'],
      ]) {
        await tx`insert into public.memberships(organization_id,user_id,role,display_name)
          select ${org},id,${role},${role} from auth.users where email=${address}`;
      }
      await tx`insert into public.cycles(id,organization_id,slug,title,state,deadline,eligibility,subteams,form_definition)
        values(${cycle},${org},'notes','Notes cycle','open',now()+interval '1 day','Students',${tx.json(subteams)},${tx.json(questions)})`;
      await tx`insert into public.cycle_rubrics(cycle_id,definition) values(${cycle},${tx.json(rubric)})`;
      await tx`insert into public.interview_rubrics(cycle_id,definition) values(${cycle},${tx.json(rubric.slice(0, 1))})`;
      const snapshot = {
        ...draft(),
        email: email('applicant'),
        subteams,
        form_definition: questions,
        attachments: [],
      };
      await tx`insert into public.applications(id,organization_id,cycle_id,applicant_id,lifecycle,snapshot,submitted_at)
        select ${app},${org},${cycle},id,'submitted',${tx.json(snapshot)},now() from auth.users where email=${email('applicant')}`;
      await tx`insert into public.application_workflow(application_id,organization_id,stage) values(${app},${org},'interview')`;
      const prompts = [
        { id: 'project', label: first, hint: '' },
        { id: 'change', label: second, hint: '' },
      ];
      await tx`insert into public.interview_assignments(id,organization_id,application_id,interviewer_id,spoken_questions)
        select ${assignment},${org},${app},id,${tx.json(prompts)} from auth.users where email=${email('interviewer')}`;
    });
    await Promise.all([interviewer.goto(review), viewer.goto(review), applicant.goto(review)]);
    await expect(applicant.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
    await expect(applicant.getByLabel(label(first))).toHaveCount(0);
    const editA = interviewer.getByLabel(label(first)),
      editB = interviewer.getByLabel(label(second));
    const viewA = viewer.getByLabel(label(first)),
      viewB = viewer.getByLabel(label(second));
    await expect(viewA).toHaveAttribute('readonly', '');
    const evaluation = interviewer.getByRole('form', { name: 'Interview evaluation' });
    const privateDraft = 'A private rubric observation.';
    await evaluation.getByLabel(/Supporting evidence/).fill(privateDraft);
    await evaluation.getByRole('button', { name: 'Save interview draft' }).click();
    await expect(interviewer.getByText('Draft saved.', { exact: true })).toBeVisible();
    expect(await viewer.content()).not.toContain(privateDraft);

    const sentence = 'Explained the prototype design and tested each revision with students.';
    const typing = editA.pressSequentially(sentence, { delay: 110 });
    await expect(viewA).toHaveValue(/^Explained/);
    expect((await viewA.inputValue()).length).toBeLessThan(sentence.length);
    await expect(editA).toBeFocused();
    await typing;
    await expect(viewA).toHaveValue(sentence);
    await editB.fill('Would test a larger sample.');
    await expect(viewB).toHaveValue('Would test a larger sample.');
    await editA.fill('');
    await expect(viewA).toHaveValue('');

    await interviewer.getByText('Edit spoken questions', { exact: true }).click();
    await interviewer.getByLabel('Spoken questions Markdown').fill(`## ${second}\n\n## ${first}`);
    await interviewer.getByRole('button', { name: 'Save spoken questions' }).click();
    await expect(viewer.getByRole('textbox', { name: /^Notes for / }).first()).toHaveAccessibleName(
      label(second),
    );
    await expect(viewB).toHaveValue('Would test a larger sample.');
    await viewer.context().setOffline(true);
    await editB.fill('Revised while the lead was offline.');
    await viewer.context().setOffline(false);
    await expect(viewB).toHaveValue('Revised while the lead was offline.');

    const grantLead = (active: boolean) =>
      sql`update public.memberships set active=${active} where organization_id=${org} and role='lead'`;
    await grantLead(false);
    await expect(viewB).toHaveCount(0);
    await editB.fill('After access changed.');
    const api = `/api/interviews/${assignment}/notes`;
    for (const session of [viewer, applicant]) {
      const response = await session.request.get(api);
      expect([401, 403, 404]).toContain(response.status());
      expect(await response.text()).not.toContain('After access changed.');
    }
    await grantLead(true);
    await viewer.goto(review);
    await expect(viewB).toHaveValue('After access changed.');
    await evaluation.getByLabel('Assessment', { exact: true }).selectOption('3');
    await evaluation.getByLabel('Interview recommendation').selectOption('advance');
    await editB.fill('Final words immediately before submission.');
    await evaluation.getByRole('button', { name: 'Submit interview evaluation' }).click();
    await expect(interviewer.getByRole('heading', { name: 'Submitted evaluation' })).toBeVisible();
    await viewer.reload();
    await expect(viewB).toHaveValue('Final words immediately before submission.');
    await expect(viewA).toHaveValue('');
    await expect(viewer.getByText(privateDraft, { exact: true })).toBeVisible();
  } finally {
    await Promise.all([viewer.close(), applicant.close(), sql.end()]);
  }
});
