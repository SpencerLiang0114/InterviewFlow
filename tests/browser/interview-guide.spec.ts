import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { rubric } from '../../scripts/fixtures';
import { signIn } from './sign-in';

test('visitors and returning applicants read the same Interview Guide', async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/teams/fieldwork/fall-2026');
  const link = page.getByRole('link', { name: 'Interview Guide', exact: true });
  await expect(link).toHaveAttribute('href', '/interview-guide');
  for (let i = 0; i < 12 && !(await link.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(link).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/interview-guide');
  await expect(page).toHaveTitle('Interview Guide · InterviewFlow');
  await expect(page.getByRole('heading', { level: 1, name: 'Interview Guide' })).toBeVisible();
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Talk through your work' })).toBeVisible();
  await expect(main).toContainText('I wrote the search feature');
  const publishedGuide = await main.innerText();
  expect(await page.content()).not.toContain(rubric[0].description);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }

  for (const email of ['applicant175@example.test', 'applicant198@example.test']) {
    const applicant = await browser.newPage();
    try {
      await signIn(applicant, email);
      await applicant.getByRole('link', { name: /Fall 2026 recruitment/ }).click();
      await expect(applicant).toHaveURL(/\/applications\/[\da-f-]+$/);
      await applicant.getByRole('link', { name: 'Interview Guide', exact: true }).click();
      await expect(applicant).toHaveURL('/interview-guide');
      await expect(applicant.getByRole('main')).toHaveText(publishedGuide, { useInnerText: true });
    } finally {
      await applicant.close();
    }
  }
});
