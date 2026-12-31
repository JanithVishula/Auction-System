import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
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

async function photo(name: string, background: string) {
  const picture = sharp({ create: { width: 2000, height: 1500, channels: 3, background } });
  return { name, mimeType: 'image/jpeg', buffer: await picture.jpeg().toBuffer() };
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
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  // Photos are saved at once, without losing what is typed in the form.
  await page.getByLabel('Description').fill('One owner.\nServiced every year. Blue.');
  await page
    .getByLabel('Add photos')
    .setInputFiles([
      await photo('front.jpg', '#1f4e79'),
      { name: 'notes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a photo') },
      await photo('side.jpg', '#8a9a5b'),
    ]);
  await expect(page.getByText('Added 2 photos')).toBeVisible();
  await expect(page.getByText('notes.jpg: This file is not a JPEG')).toBeVisible();
  await page.getByRole('button', { name: 'Make main photo: photo 2' }).click();
  await expect(page.getByText('Main photo changed')).toBeVisible();
  await expect(page.getByLabel('Description')).toHaveValue(/Blue/);
  await page.getByLabel('Description').fill('One owner.\nServiced every year.');
  await checkPage(page);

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
  const large = visitor.getByRole('img', { name: `${title}, photo 1 of 2` });
  await expect(large).toHaveJSProperty('naturalWidth', 1600);
  await visitor.getByRole('button', { name: 'Show photo 2' }).click();
  await expect(visitor.getByRole('img', { name: `${title}, photo 2 of 2` })).toBeVisible();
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

test('join an auction, bid and buy', async ({ page, browser }) => {
  const bidderEmail = `${randomUUID()}@example.com`;
  try {
    await confirmEmail(page);
    await createDraft(page);
    await fillRequired(page);
    await page.getByLabel('Buy now price').fill('8000');
    await button(page, 'Review and publish').click();
    await button(page, 'Publish').click();
    await expect(page.getByText('This is your auction, so you cannot bid.')).toBeVisible();
    const { pathname } = new URL(page.url());

    // Signing in leads back to the auction.
    const context = await browser.newContext();
    const bidder = await context.newPage();
    await register(bidder, bidderEmail, 'Ben Silva');
    await bidder.goto(await linkFrom(bidderEmail, 'Confirm your email address'));
    await expect(heading(bidder, 'Email address confirmed')).toBeVisible();
    await bidder.goto(pathname);
    await checkPage(bidder);
    await main(bidder).getByRole('link', { name: 'Sign in to bid' }).click();
    await signIn(bidder, bidderEmail);
    await expect(heading(bidder, title)).toBeVisible();
    await checkPage(bidder);
    await button(bidder, 'Join this auction').click();
    await expect(bidder.getByText('You are Bidder 1.')).toBeFocused();

    // A second tab, which will not know about the bid made in the first.
    const oldTab = await context.newPage();
    await oldTab.goto(pathname);
    await button(oldTab, 'Use $5,000.00').click();
    await expect(oldTab.getByLabel('Your bid')).toBeFocused();

    await button(bidder, 'Continue').click();
    await expect(bidder.getByText('Enter an amount, such as 5,000 or 99.50')).toBeVisible();
    await bidder.getByLabel('Your bid').fill('4,999.99');
    await button(bidder, 'Continue').click();
    await expect(bidder.getByText('Bid at least $5,000.00')).toBeVisible();
    await checkPage(bidder);
    await bidder.getByLabel('Your bid').fill('5,000');
    await button(bidder, 'Continue').click();
    await expect(bidder.getByRole('heading', { name: 'Bid $5,000.00?' })).toBeFocused();
    await checkPage(bidder);

    // The answer to the first try gets lost, although the bid arrived.
    await bidder.route(
      '**/bids',
      async (route) => {
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );
    await button(bidder, 'Confirm bid').click();
    await expect(bidder.getByText('The server did not answer properly.')).toBeVisible();
    await button(bidder, 'Try again').click();
    await expect(bidder.getByText('Your bid of $5,000.00 was accepted.')).toBeVisible();
    await expect(bidder.getByText('You have the highest bid.')).toBeVisible();
    await expect(bidder.getByLabel('Your bid')).toBeFocused();
    await expect(bidder.getByText('At least $5,100.00')).toBeVisible();
    const bids = bidder.getByRole('region', { name: 'Bids' }).getByRole('listitem');
    await expect(bids).toHaveCount(1);
    await checkPage(bidder);

    await button(oldTab, 'Continue').click();
    await button(oldTab, 'Confirm bid').click();
    await expect(oldTab.getByText('The minimum bid is now $5,100.00.')).toBeVisible();
    await expect(oldTab.getByText('At least $5,100.00')).toBeVisible();
    await expect(oldTab.getByLabel('Your bid')).toBeFocused();

    await button(bidder, 'Buy now for $8,000.00').click();
    await button(bidder, 'Confirm and buy').click();
    await expect(bidder.getByRole('heading', { name: 'Bidding has ended' })).toBeFocused();
    // Closed by the worker a moment later, without reloading the page.
    await expect(bidder.getByText('You won. You pay $8,000.00.')).toBeVisible();
    await expect(bidder.getByRole('link', { name: email })).toBeVisible();
    await expect(bids).toHaveCount(2);
    await checkPage(bidder);

    // The emails lead to the auction.
    expect(await linkFrom(bidderEmail, `You won: ${title}`)).toContain(pathname);
    await page.goto(await linkFrom(email, `Sold: ${title}`));
    await expect(page.getByText('Sold to Bidder 1 for $8,000.00.')).toBeVisible();
    await expect(page.getByRole('link', { name: bidderEmail })).toBeVisible();
    await page.goto(pathname.replace('/auctions', '/my-auctions'));
    await expect(page.getByText('Sold to Bidder 1 for $8,000.00.')).toBeVisible();
    await checkPage(page);

    // Others see a number, never a name or an email address.
    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(pathname);
    await expect(visitor.getByText('Sold for $8,000.00.')).toBeVisible();
    await expect(visitor.getByText('Bidder 1')).toHaveCount(2);
    const everything = await visitor.content();
    for (const secret of ['Ben Silva', bidderEmail, email]) {
      expect(everything).not.toContain(secret);
    }
  } finally {
    await deleteEmailsTo(bidderEmail);
  }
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
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'See the public page' }).click();
  await expect(page.getByText('$250.00')).toBeVisible();

  await page.goto('/auctions?phase=scheduled');
  await expect(page.getByRole('link', { name: title })).toBeVisible();
  await page.goto('/auctions/nonsense');
  await expect(heading(page, 'Page not found')).toBeVisible();
});
