import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { deleteEmailsTo } from '../apps/server/src/testing/mailpit.js';
import { checkPage, heading, linkFrom, main, register, signIn } from './helpers.js';

let email: string;
let title: string;

test.beforeEach(async ({ page }) => {
  email = `${randomUUID()}@example.com`;
  title = `Toyota Corolla ${randomUUID().slice(0, 8)}`;
  await register(page, email);
  await page.goto('/sign-in');
  await signIn(page, email);
  await expect(heading(page, 'Your account')).toBeVisible();
});
test.afterEach(() => deleteEmailsTo(email));

const button = (page: Page, name: string) => main(page).getByRole('button', { name });

async function confirmEmail(page: Page) {
  await page.goto(await linkFrom(email, 'Confirm your email address'));
  await expect(heading(page, 'Email address confirmed')).toBeVisible();
}

async function createDraft(page: Page) {
  await page.goto('/my-auctions/new');
  await page.getByLabel('What are you selling?').fill(title);
  await button(page, 'Continue').click();
  await expect(heading(page, title)).toBeFocused();
}

/** A date-and-time field's value, some days from now. */
function inDays(days: number): string {
  const time = new Date(Date.now() + days * 86_400_000);
  time.setMinutes(time.getMinutes() - time.getTimezoneOffset());
  return time.toISOString().slice(0, 16);
}

async function fillRequired(page: Page) {
  await page.getByLabel('Start price').fill('5,000');
  await page.getByLabel('Minimum increase').fill('100');
  await page.getByLabel('End', { exact: true }).fill(inDays(7));
}

test('create, publish, find and cancel an auction', async ({ page, browser }) => {
  await page.goto('/my-auctions/new');
  await expect(heading(page, 'Confirm your email address first')).toBeVisible();
  await confirmEmail(page);
  await createDraft(page);
  await checkPage(page);

  // Publishing names everything that is missing.
  await button(page, 'Review and publish').click();
  await expect(page.getByText('Fix 3 fields above.')).toBeVisible();
  await expect(page.getByLabel('Start price')).toBeFocused();
  await checkPage(page);

  await page.getByLabel('Description').fill('One owner.\nServiced every year.');
  await button(page, 'Add a detail').click();
  await page.getByLabel('Name').fill('Mileage');
  await page.getByLabel('Value').fill('42,000 km');
  await page.getByLabel('Start price').fill('5.000,00');
  await button(page, 'Save draft').click();
  await expect(page.getByText('Enter an amount, such as 5,000 or 99.50')).toBeVisible();
  await page.getByLabel('Start price').fill('5,000');
  await button(page, 'Use $100.00').click();
  await expect(page.getByLabel('Minimum increase')).toHaveValue('100');
  await page.getByLabel('Buy now price').fill('8000');
  await page.getByLabel('Reserve price').fill('6543.21');
  await page.getByLabel('End', { exact: true }).fill(inDays(7));
  await button(page, 'Save draft').click();
  await expect(page.getByText('Saved')).toBeVisible();

  // Everything is still there after a reload.
  await page.reload();
  await expect(page.getByLabel('Description')).toHaveValue('One owner.\nServiced every year.');
  await expect(page.getByLabel('Value')).toHaveValue('42,000 km');
  await expect(page.getByLabel('Reserve price')).toHaveValue('6543.21');

  await button(page, 'Review and publish').click();
  await expect(heading(page, 'Check your auction')).toBeFocused();
  await checkPage(page);
  await button(page, 'Publish').click();
  await expect(heading(page, title)).toBeFocused();

  // Someone who is not signed in finds it by its description, without the reserve price.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto('/auctions');
  await visitor.getByLabel('Search').fill(`serviced ${title.split(' ').at(-1)}`);
  await button(visitor, 'Search').click();
  await checkPage(visitor);
  await visitor.getByRole('link', { name: title }).click();
  await expect(heading(visitor, title)).toBeFocused();
  await expect(visitor.getByText('$8,000.00')).toBeVisible();
  await expect(visitor.getByText('There is a secret reserve price.')).toBeVisible();
  expect(await visitor.content()).not.toContain('6,543');
  await checkPage(visitor);

  await page.goto('/my-auctions');
  await checkPage(page);
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByText('$6,543.21')).toBeVisible();
  await button(page, 'Cancel the auction').click();
  await expect(page.getByText('Enter a reason')).toBeVisible();
  await page.getByLabel('Reason').fill('Sold to a friend');
  await button(page, 'Cancel the auction').click();
  await expect(heading(page, title)).toBeFocused();
  await expect(button(page, 'Cancel the auction')).toBeHidden();
  await visitor.reload();
  await expect(visitor.getByText('Reason: Sold to a friend')).toBeVisible();
  await checkPage(visitor);
});

test('change a scheduled auction', async ({ page }) => {
  await confirmEmail(page);
  await createDraft(page);
  await fillRequired(page);
  await page.getByLabel('Start (optional)').fill(inDays(2));
  await button(page, 'Review and publish').click();
  await button(page, 'Publish').click();
  await expect(page.getByText(/^Bidding opens/)).toBeVisible();

  await page.goto('/my-auctions');
  await page.getByRole('link', { name: title }).click();
  await page.getByLabel('Start', { exact: true }).fill('');
  await button(page, 'Save changes').click();
  await expect(page.getByText('Choose a start time')).toBeVisible();
  await expect(page.getByLabel('Start', { exact: true })).toBeFocused();
  await page.getByLabel('Start', { exact: true }).fill(inDays(3));
  await page.getByLabel('Minimum increase').fill('250');
  await button(page, 'Save changes').click();
  await expect(page.getByText('Saved')).toBeVisible();
  await page.getByRole('link', { name: 'See the public page' }).click();
  await expect(page.getByText('$250.00')).toBeVisible();

  await page.goto('/auctions?phase=scheduled');
  await expect(page.getByRole('link', { name: title })).toBeVisible();
  await page.goto('/auctions/nonsense');
  await expect(heading(page, 'Page not found')).toBeVisible();
});
