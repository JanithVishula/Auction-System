import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { emailsTo } from '../apps/server/src/testing/mailpit.js';

export const PASSWORD = 'correct horse';

export const main = (page: Page) => page.getByRole('main');
export const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

/** Checks accessibility (NFR-USA-03) and that the page fits a small phone (NFR-USA-02). */
export async function checkPage(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations).toEqual([]);

  const size = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  if (size) await page.setViewportSize(size);
}

export async function register(page: Page, email: string, name = 'Ann Perera') {
  await page.goto('/register');
  await page.getByLabel('Display name').fill(name);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await main(page).getByRole('button', { name: 'Register' }).click();
  await expect(heading(page, 'Check your email')).toBeFocused();
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await main(page).getByRole('button', { name: 'Sign in' }).click();
}

export async function linkFrom(email: string, subject: string): Promise<string> {
  let link: string | undefined;
  await expect(async () => {
    const found = (await emailsTo(email)).find((message) => message.subject === subject);
    link = found?.text.match(/http\S+/)?.[0];
    expect(link).toBeDefined();
  }).toPass({ timeout: 15_000 });
  return link as string;
}
