import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import postgres from 'postgres';
import { draft, questions, subteams } from '../../scripts/fixtures';
import { localOnly } from '../auth';
import { signIn } from './sign-in';

test('a designated reviewer copies each published outcome to Bcc and loses access on revocation', async ({
  page: lead,
  browser,
  baseURL,
}) => {
  localOnly();
  const reviewerContext = await browser.newContext();
  const reviewer = await reviewerContext.newPage();
  const composer = await reviewerContext.newPage();
  const sql = postgres(process.env.DATABASE_URL!);
  const org = randomUUID(),
    cycle = randomUUID();
  const leadEmail = `mail-lead-${org}@example.test`,
    reviewerEmail = `mail-reviewer-${org}@example.test`;
  const path = `/workspace/decision-emails?org=${org}&cycle=${cycle}`;
  const results = ['accepted', 'waitlisted', 'rejected'];
  const addresses = ['ada@example.test', 'bo@example.test', 'cal@example.test'];
  try {
    await Promise.all([signIn(lead, leadEmail), signIn(reviewer, reviewerEmail)]);
    await sql.begin(async (tx) => {
      await tx`insert into public.organizations(id,slug,name,description,contact_email)
        values(${org},${org},'Decision mail team','Test',${leadEmail})`;
      for (const [email, role, name] of [
        [leadEmail, 'lead', 'Team lead'],
        [reviewerEmail, 'reviewer', 'Alex Reviewer'],
      ]) {
        await tx`insert into public.memberships(organization_id,user_id,role,display_name)
          select ${org},id,${role},${name} from auth.users where email=${email}`;
      }
      await tx`insert into public.cycles(id,organization_id,slug,title,state,deadline,eligibility,subteams,form_definition)
        values(${cycle},${org},'decisions','Decision cycle','closed',now(),'Students',${tx.json(subteams)},${tx.json(questions)})`;
      for (const [i, outcome] of results.entries()) {
        const user = randomUUID(),
          app = randomUUID();
        await tx`insert into auth.users(instance_id,id,aud,role,email) values('00000000-0000-0000-0000-000000000000',${user},'authenticated','authenticated',${user + '@example.test'})`;
        const snapshot = {
          ...draft(),
          email: addresses[i],
          subteams,
          form_definition: questions,
          attachments: [],
        };
        await tx`insert into public.applications(id,organization_id,cycle_id,applicant_id,lifecycle,snapshot,submitted_at)
          values(${app},${org},${cycle},${user},'submitted',${tx.json(snapshot)},now())`;
        await tx`insert into public.published_decisions(application_id,version,draft_revision,outcome,applicant_message)
          values(${app},1,1,${outcome},'Published result')`;
      }
    });

    const outboxCount = async () => {
      const [row] = await sql`select count(*)::int as n from public.outbox_events`;
      return row.n;
    };
    const before = await outboxCount();
    await reviewer.goto(`/workspace?org=${org}&cycle=${cycle}`);
    await expect(reviewer.getByRole('link', { name: 'Decision emails' })).toHaveCount(0);
    await reviewer.goto(path);
    await expect(reviewer.getByRole('button', { name: 'Copy emails' })).toHaveCount(0);
    await lead.goto('/');
    await expect(lead.getByRole('heading', { name: /^Applications/ })).toBeVisible();
    await lead.goto(path);
    const permission = lead.getByRole('checkbox', { name: 'Allow email export for Alex Reviewer' });
    await permission.check();
    await lead.getByRole('button', { name: 'Save reviewer access' }).click();
    await expect
      .poll(
        async () =>
          (await sql`select user_id from public.decision_email_exporters where cycle_id=${cycle}`)
            .length,
      )
      .toBe(1);

    await reviewer.goto(`/workspace?org=${org}&cycle=${cycle}&tab=reviews`);
    await reviewer.getByRole('link', { name: 'Decision emails', exact: true }).click();
    const outcome = reviewer.getByRole('combobox', { name: 'Outcome', exact: true });
    const copy = reviewer.getByRole('button', { name: 'Copy emails' });
    await reviewer
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
    await composer.route('**/test-mail-composer', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<label>Bcc <textarea></textarea></label>' }),
    );
    await composer.goto(new URL('/test-mail-composer', baseURL).href);
    const bcc = composer.getByRole('textbox', { name: 'Bcc' });
    for (const [i, group] of results.entries()) {
      await reviewer.bringToFront();
      await outcome.selectOption(group);
      await expect(reviewer.getByText('1 recipient', { exact: true })).toBeVisible();
      await copy.click();
      await expect
        .poll(() => reviewer.evaluate(() => navigator.clipboard.readText()))
        .toBe(addresses[i]);
      await composer.bringToFront();
      await bcc.fill('');
      await bcc.press('ControlOrMeta+v');
      await expect(bcc).toHaveValue(addresses[i]);
    }

    await sql`insert into public.published_decisions(application_id,version,draft_revision,outcome,applicant_message)
      select id,2,2,'accepted','Promoted' from public.applications where cycle_id=${cycle} and snapshot->>'email'=${addresses[1]}`;
    await reviewer.bringToFront();
    await outcome.selectOption('waitlisted');
    await expect(reviewer.getByText('0 recipients', { exact: true })).toBeVisible();
    await reviewer.evaluate(() =>
      Object.defineProperty(navigator.clipboard, 'writeText', {
        value: () => Promise.reject(new DOMException('Clipboard denied', 'NotAllowedError')),
      }),
    );
    await outcome.selectOption('accepted');
    await expect(reviewer.getByText('2 recipients', { exact: true })).toBeVisible();
    await copy.click();
    const fallback = reviewer.getByRole('textbox', { name: 'Email addresses' });
    await expect(fallback).toHaveValue(addresses.slice(0, 2).join(', '));
    await permission.uncheck();
    await lead.getByRole('button', { name: 'Save reviewer access' }).click();
    await expect
      .poll(
        async () =>
          (await sql`select user_id from public.decision_email_exporters where cycle_id=${cycle}`)
            .length,
      )
      .toBe(0);
    await copy.click();
    await expect(fallback).toHaveCount(0);
    await expect(
      reviewer.getByRole('alert').filter({ hasText: /access|unavailable/i }),
    ).toBeVisible();
    expect(await outboxCount()).toBe(before);
    await reviewer.reload();
    await expect(reviewer.getByRole('heading', { name: 'Access unavailable' })).toBeVisible();
  } finally {
    await Promise.all([reviewerContext.close(), sql.end()]);
  }
});
