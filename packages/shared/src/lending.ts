/** An amount range one organisation lends for one product type and currency (from an enabled offer card). */
export interface LendRange {
  Currency: string;
  MinAmt: number;
  MaxAmt: number | null;
}

/**
 * Can an organisation lend this amount, by its enabled offer cards of the product type? Without any card yet — yes
 * (only the limits set in the admin count). The wizard's list and the API's check on sending use the same rule.
 */
export const lendsAmount = (ranges: LendRange[], amount: number, currency: string): boolean =>
  !ranges.length || ranges.some((r) => r.Currency === currency && amount >= r.MinAmt && amount <= (r.MaxAmt ?? Infinity));
