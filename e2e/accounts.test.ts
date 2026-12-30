import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { deleteEmailsTo, emailsTo } from '../apps/server/src/testing/mailpit.js';

const PASSWORD = 'correct horse';
let email: string;

test.beforeEach(() => {
  email = `${randomUUID()}@example.com`;
});
test.afterEach(() => deleteEmailsTo(email));

const main = (page: Page) => page.getByRole('main');
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

/** Checks accessibility (NFR-USA-03) and that the page fits a small phone (NFR-USA-02). */
async function checkPage(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations).toEqual([]);

  const size = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  if (size) await page.setViewportSize(size);
}

async function register(page: Page, name = 'Ann Perera') {
  await page.goto('/register');
  await page.getByLabel('Display name').fill(name);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await main(page).getByRole('button', { name: 'Register' }).click();
  await expect(heading(page, 'Check your email')).toBeFocused();
}

async function signIn(page: Page, password = PASSWORD) {
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await main(page).getByRole('button', { name: 'Sign in' }).click();
}

async function linkFrom(subject: string): Promise<string> {
  let link: string | undefined;
  await expect(async () => {
    const found = (await emailsTo(email)).find((message) => message.subject === subject);
    link = found?.text.match(/http\S+/)?.[0];
    expect(link).toBeDefined();
  }).toPass({ timeout: 15_000 });
  return link as string;
}

test('register, confirm the address, change the name and sign out', async ({ page }) => {
  await register(page);
  await checkPage(page);

  await page.goto('/account');
  await expect(heading(page, 'Sign in')).toBeVisible();
  await checkPage(page);
  await signIn(page);
  await expect(heading(page, 'Your account')).toBeVisible();
  await expect(page.getByText('Not confirmed yet.')).toBeVisible();
  await checkPage(page);

  const link = await linkFrom('Confirm your email address');
  await page.goto(link.replace(/token=[^&]+/, 'token=wrong'));
  await expect(heading(page, 'This link no longer works')).toBeVisible();
  await page.goto(link);
  await expect(heading(page, 'Email address confirmed')).toBeVisible();
  await main(page).getByRole('link', { name: 'Go to your account' }).click();
  await expect(page.getByText('Confirmed', { exact: true })).toBeVisible();

  const longName = 'W'.repeat(50);
  await page.getByLabel('Display name').fill(longName);
  await main(page).getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  await expect(page.getByRole('banner').getByRole('link', { name: longName })).toBeVisible();
  await checkPage(page);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible();
  await checkPage(page);
});

test('reset a forgotten password', async ({ page }) => {
  await register(page);
  await page.goto('/sign-in');
  await signIn(page, 'wrong password');
  await expect(page.getByText('do not match an account')).toBeVisible();

  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(heading(page, 'Forgot your password?')).toBeFocused();
  await page.getByLabel('Email address').fill(email);
  await main(page).getByRole('button', { name: 'Send the link' }).click();
  await expect(heading(page, 'Check your email')).toBeFocused();

  const link = await linkFrom('Reset your password');
  await page.goto(link);
  await checkPage(page);
  const choosePassword = async (password: string) => {
    await page.getByLabel('New password', { exact: true }).fill(password);
    await main(page).getByRole('button', { name: 'Change password' }).click();
  };
  await choosePassword('brand new pass');
  await expect(heading(page, 'Password changed')).toBeFocused();

  await page.goto(link);
  await choosePassword('another password');
  await expect(page.getByText('expired or was already used')).toBeVisible();

  await page.goto('/sign-in');
  await signIn(page, 'brand new pass');
  await expect(heading(page, 'Your account')).toBeVisible();
});

test('explains mistakes, limits and a missing server', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Email address').fill('nope');
  await main(page).getByRole('button', { name: 'Register' }).click();
  await expect(page.getByLabel('Display name')).toBeFocused();
  await expect(page.getByText('Enter an address like name@example.com')).toBeVisible();
  await expect(page.getByText('Use at least 8 characters')).toBeVisible();
  await checkPage(page);

  await page.goto('/sign-in');
  const message = 'Too many tries. Try again in 5 minutes.';
  await page.route('**/api/auth/sign-in/email', (route) =>
    route.fulfill({ status: 429, json: { code: 'TOO_MANY_REQUESTS', message } }),
  );
  await signIn(page);
  await expect(page.getByText(message)).toBeVisible();

  await page.unroute('**/api/auth/sign-in/email');
  await page.route('**/api/auth/**', (route) => route.abort());
  await signIn(page);
  await expect(page.getByText('The server did not answer properly')).toBeVisible();
});
