/** Digits after the decimal point: 2 for dollars, 0 for yen. */
export function currencyDigits(currency: string): number {
  const format = new Intl.NumberFormat('en', { style: 'currency', currency });
  return format.resolvedOptions().maximumFractionDigits ?? 2;
}

/** 500000 cents becomes "$5,000.00". */
export function formatMoney(amount: number, currency: string): string {
  const value = amount / 10 ** currencyDigits(currency);
  return new Intl.NumberFormat('en', { style: 'currency', currency }).format(value);
}
