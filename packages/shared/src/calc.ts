// Offer calculation — monthly payment (annuity or declining), totals and effective annual rate.
// Same method as the prototypes (admin `calcOffer`, partner `terms`, customer `demoTerms`), now in one place.

export interface OfferTerms {
  /** Loan amount. */
  amount: number;
  /** Term in months. */
  months: number;
  /** Nominal annual rate, %. */
  rate: number;
  /** One-off fee, in money. */
  fee?: number;
  /** Insurance per month, in money. */
  insMonth?: number;
  /** Declining payments: an equal part of the principal every month + interest on what is left. Default — annuity (equal payments). */
  declining?: boolean;
}

export interface OfferCalc {
  /** Monthly payment including insurance; with declining payments — the first (highest) one. */
  monthly: number;
  /** The last month's payment: the same as `monthly` for an annuity, the lowest one with declining payments. */
  last: number;
  /** Total interest paid. */
  interest: number;
  /** Total insurance paid. */
  insTotal: number;
  /** Everything paid except the principal (fee + interest + insurance). */
  costTotal: number;
  /** Total paid: principal + interest + insurance + fee. */
  total: number;
  /** Effective annual rate, % with one decimal (accounts for fee and insurance). */
  eff: number;
}

/** Monthly rate i such that the present value of `n` payments (from `first`, each `drop` lower) equals `cash` (bisection). */
const monthlyIrr = (cash: number, first: number, drop: number, n: number): number => {
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    const v = Math.pow(1 + mid, -n);
    const a = (1 - v) / mid;
    // payments that go down evenly = equal payments less a growing series
    const pv = first * a - (drop * (a - n * v)) / mid;
    if (pv > cash) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
};

export const calcOffer = (t: OfferTerms): OfferCalc | null => {
  const amt = +t.amount || 0;
  const n = Math.round(+t.months || 0);
  const r = (+t.rate || 0) / 1200;
  const fee = +(t.fee ?? 0) || 0;
  const ins = +(t.insMonth ?? 0) || 0;
  if (amt <= 0 || n <= 0) return null;
  const part = amt / n;
  const declining = !!t.declining && r > 0;
  const pay = declining ? part + amt * r : r ? (amt * r) / (1 - Math.pow(1 + r, -n)) : part;
  // declining: every month the interest is counted on one part less
  const drop = declining ? part * r : 0;
  const monthly = pay + ins;
  const interest = declining ? (amt * r * (n + 1)) / 2 : pay * n - amt;
  const insTotal = ins * n;
  const eff = (Math.pow(1 + monthlyIrr(amt - fee, monthly, drop, n), 12) - 1) * 100;
  return {
    monthly: Math.round(monthly),
    last: Math.round(monthly - drop * (n - 1)),
    interest: Math.round(interest),
    insTotal: Math.round(insTotal),
    costTotal: Math.round(fee + interest + insTotal),
    total: Math.round(amt + interest + insTotal + fee),
    eff: Math.round(eff * 10) / 10,
  };
};

/** The card field "payment type" and its choice for declining payments (admin: product → offer fields). */
export const DECLINING = 'კლებადი';
export const isDeclining = (values: Record<string, unknown> | null | undefined): boolean => (values?.PayType ?? values?.payType) === DECLINING;

/** An offer as the API gives it → its calculation; the payment type comes from the card values kept with the offer. */
export const calcOfferRow = (o: { Amount: number; Months: number; Rate: number; Fee: number; InsMonth: number; Values?: Record<string, unknown> | null }) =>
  calcOffer({ amount: o.Amount, months: o.Months, rate: o.Rate, fee: o.Fee, insMonth: o.InsMonth, declining: isDeclining(o.Values) });

/** The monthly payment as text: one amount, or "first → last" with declining payments. */
export const monthlyText = (c: { monthly: number; last: number } | null | undefined, money: (n: number) => string): string =>
  !c ? '-' : c.last < c.monthly ? `${money(c.monthly)} → ${money(c.last)}` : money(c.monthly);
