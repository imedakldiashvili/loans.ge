import { describe, expect, it } from 'vitest';
import { lendsAmount } from '../src';

describe('lendsAmount', () => {
  const cards = [
    { Currency: 'GEL', MinAmt: 500, MaxAmt: 1000 },
    { Currency: 'GEL', MinAmt: 5000, MaxAmt: null },
    { Currency: 'USD', MinAmt: 100, MaxAmt: 300 },
  ];
  it.each([
    [499, 'GEL', false], [500, 'GEL', true], [1000, 'GEL', true], [1001, 'GEL', false], [5000, 'GEL', true], [900000, 'GEL', true],
    [200, 'USD', true], [500, 'USD', false], [500, 'EUR', false],
  ])('%i %s → %s', (amount, currency, ok) => expect(lendsAmount(cards, amount, currency)).toBe(ok));
  it('no cards yet: not limited by them', () => expect(lendsAmount([], 100, 'GEL')).toBe(true));
});
