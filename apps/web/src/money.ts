/** Digits after the decimal point: 2 for dollars, 0 for yen. */
function digitsOf(currency: string): number {
  const format = new Intl.NumberFormat('en', { style: 'currency', currency });
  return format.resolvedOptions().maximumFractionDigits ?? 2;
}

/** 500000 cents becomes "$5,000.00". */
export function formatMoney(amount: number, currency: string): string {
  const value = amount / 10 ** digitsOf(currency);
  return new Intl.NumberFormat('en', { style: 'currency', currency }).format(value);
}

/** 500000 cents becomes "5000" and 9950 becomes "99.50", ready for a form field. */
export function moneyToText(amount: number | null, currency: string): string {
  if (amount === null) return '';
  const digits = digitsOf(currency);
  return (amount / 10 ** digits).toFixed(digits).replace(/\.0+$/, '');
}

/** "5,000.50" becomes 500050 cents. Empty gives null, and anything unclear gives NaN. */
export function textToMoney(text: string, currency: string): number | null {
  const clean = text.trim();
  if (clean === '') return null;
  const match = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/.exec(clean);
  const digits = digitsOf(currency);
  const [, whole = '', fraction = ''] = match ?? [];
  if (!match || fraction.length > digits) return NaN;
  // Joined as text, because 1.1 * 100 is not exactly 110 for a computer.
  return Number(whole.replaceAll(',', '') + fraction.padEnd(digits, '0'));
}

/** About 2% of the start price, rounded down to 1, 2 or 5 followed by zeros. */
export function suggestIncrease(startPrice: number): number {
  const target = Math.max(1, startPrice * 0.02);
  const power = 10 ** Math.floor(Math.log10(target) + 1e-9);
  const step = [5, 2, 1].find((candidate) => candidate * power <= target + 1e-9) ?? 1;
  return step * power;
}

export const CURRENCIES = [
  'AED',
  'AUD',
  'CAD',
  'CHF',
  'CNY',
  'EUR',
  'GBP',
  'INR',
  'JPY',
  'LKR',
  'MYR',
  'NZD',
  'SGD',
  'USD',
  'ZAR',
];

export function currencyName(code: string): string {
  return `${new Intl.DisplayNames('en', { type: 'currency' }).of(code) ?? code} (${code})`;
}
