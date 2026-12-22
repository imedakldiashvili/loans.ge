import { describe, expect, it } from 'vitest';
import { calcOffer, calcOfferRow, monthlyText } from '../src';

describe('calcOffer', () => {
  it('computes an annuity without fee or insurance (effective = nominal compounded)', () => {
    const c = calcOffer({ amount: 10000, months: 12, rate: 12 })!;
    expect(c.monthly).toBe(888); // 888.49
    expect(c.interest).toBe(662);
    expect(c.total).toBe(10662);
    expect(c.eff).toBe(12.7); // (1.01)^12 − 1
  });

  it('raises the effective rate with fee and insurance', () => {
    const c = calcOffer({ amount: 10000, months: 12, rate: 12, fee: 200, insMonth: 20 })!;
    expect(c.monthly).toBe(908);
    expect(c.insTotal).toBe(240);
    expect(c.costTotal).toBe(200 + 662 + 240);
    expect(c.total).toBe(10000 + 662 + 240 + 200);
    expect(c.eff).toBeGreaterThan(12.7);
  });

  it('handles a zero rate', () => {
    const c = calcOffer({ amount: 1200, months: 12, rate: 0 })!;
    expect(c.monthly).toBe(100);
    expect(c.interest).toBe(0);
    expect(c.eff).toBe(0);
  });

  it('returns null for missing amount or term', () => {
    expect(calcOffer({ amount: 0, months: 12, rate: 10 })).toBeNull();
    expect(calcOffer({ amount: 1000, months: 0, rate: 10 })).toBeNull();
  });
});

describe('declining payments', () => {
  /** Month by month: what is paid and what is left. */
  const schedule = (amount: number, months: number, rate: number, ins = 0) => {
    const pays: number[] = [];
    let left = amount;
    for (let k = 0; k < months; k++) {
      pays.push(amount / months + (left * rate) / 1200 + ins);
      left -= amount / months;
    }
    return pays;
  };

  it.each([
    [10000, 12, 14, 100, 30],
    [100000, 120, 11.5, 1000, 0],
    [500, 3, 36, 0, 2],
    [3000, 1, 20, 0, 0],
  ])('%i for %i months at %d%%: as the month-by-month schedule', (amount, months, rate, fee, insMonth) => {
    const c = calcOffer({ amount, months, rate, fee, insMonth, declining: true })!;
    const pays = schedule(amount, months, rate, insMonth);
    const paid = pays.reduce((a, b) => a + b, 0);
    expect(c.monthly).toBe(Math.round(pays[0]));
    expect(c.last).toBe(Math.round(pays.at(-1)!));
    expect(c.total).toBe(Math.round(paid + fee));
    // the effective rate brings the payments back to the money received
    const i = Math.pow(1 + c.eff / 100, 1 / 12) - 1;
    const pv = pays.reduce((a, p, k) => a + p / Math.pow(1 + i, k + 1), 0);
    expect(Math.abs(pv - (amount - fee)) / amount).toBeLessThan(0.004); // eff is rounded to 0.1%
  });

  it('costs less interest than the annuity and starts higher', () => {
    const t = { amount: 10000, months: 24, rate: 14 };
    const a = calcOffer(t)!;
    const d = calcOffer({ ...t, declining: true })!;
    expect(d.interest).toBeLessThan(a.interest);
    expect(d.monthly).toBeGreaterThan(a.monthly);
    expect(d.last).toBeLessThan(a.monthly);
    expect(a.last).toBe(a.monthly);
    expect(d.eff).toBe(a.eff); // no fee, no insurance: the same nominal rate
  });

  it('reads the payment type from the values kept with the offer', () => {
    const o = { Amount: 10000, Months: 12, Rate: 12, Fee: 0, InsMonth: 0 };
    const money = (n: number) => `${n} ₾`;
    expect(monthlyText(calcOfferRow({ ...o, Values: { PayType: 'კლებადი' } }), money)).toBe('933 ₾ → 842 ₾');
    expect(monthlyText(calcOfferRow({ ...o, Values: { PayType: 'ანუიტეტი' } }), money)).toBe('888 ₾');
    expect(monthlyText(calcOfferRow({ ...o, Values: null }), money)).toBe('888 ₾');
  });
});
