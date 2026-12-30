import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { deleteEmailsTo } from '../apps/server/src/testing/mailpit.js';
import { checkPage, heading, linkFrom, main, register, signIn } from './helpers.js';

let email: string;

test.beforeEach(() => {
  email = `${randomUUID()}@example.com`;
});
test.afterEach(() => deleteEmailsTo(email));

test('register, confirm the address, change the name and sign out', async ({ page }) => {
  await register(page, email);
  await checkPage(page);

  await page.goto('/account');
  await expect(heading(page, 'Sign in')).toBeVisible();
  await checkPage(page);
  await signIn(page, email);
  await expect(heading(page, 'Your account')).toBeVisible();
  await expect(page.getByText('Not confirmed yet.')).toBeVisible();
  await checkPage(page);

  const link = await linkFrom(email, 'Confirm your email address');
  await page.goto(link.replace(/token=[^&]+/, 'token=wrong'));
  await expect(heading(page, 'This link no longer works')).toBeVisible();
  await page.goto(link);
  await expect(heading(page, 'Email address confirmed')).toBeVisible();
  await main(page).getByRole('link', { name: 'Go to your account' }).click();
  await expect(page.getByText('Confirmed', { exact: true })).toBeVisible();

  const longName = 'W'.repeat(50);
  await page.getByLabel('Display name').fill(longName);
  await main(page).getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('link', { name: longName })).toBeVisible();
  await checkPage(page);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible();
  await checkPage(page);
});

test('reset a forgotten password', async ({ page }) => {
  await register(page, email);
  await page.goto('/sign-in');
  await signIn(page, email, 'wrong password');
  await expect(page.getByText('do not match an account')).toBeVisible();

  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(heading(page, 'Forgot your password?')).toBeFocused();
  await page.getByLabel('Email address').fill(email);
  await main(page).getByRole('button', { name: 'Send the link' }).click();
  await expect(heading(page, 'Check your email')).toBeFocused();

  const link = await linkFrom(email, 'Reset your password');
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
  await signIn(page, email, 'brand new pass');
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
  await signIn(page, email);
  await expect(page.getByText(message)).toBeVisible();

  await page.unroute('**/api/auth/sign-in/email');
  await page.route('**/api/auth/**', (route) => route.abort());
  await signIn(page, email);
  await expect(page.getByText('The server did not answer properly')).toBeVisible();
});
