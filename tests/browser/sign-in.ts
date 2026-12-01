import { expect, type Page } from '@playwright/test';
import { inboxCode } from '../auth';

export async function signIn(page: Page, email: string, landing: string | RegExp = '/dashboard') {
  await page.goto('/sign-in');
  await page.getByLabel('Email address').fill(email);
  const since = Date.now();
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByLabel('Six-digit code')).toBeVisible();
  await page.getByLabel('Six-digit code').fill(await inboxCode(email, since));
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page).toHaveURL(landing);
}
