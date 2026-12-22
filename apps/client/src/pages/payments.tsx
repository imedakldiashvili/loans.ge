import { calcOffer, isDeclining, monthlyText } from '@loans/shared';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { api } from '../api';
import { n, t, up } from '../i18n';
import { useRefs } from '../session';
import { fmt } from '../ui';
import { AmountPicker, Start } from './home';

// Home page: "რამდენს გადაიხდი" — a loan, an amount and a term → the monthly payment, the principal, the interest,
// the extra costs and the total. Counted with the partners' real terms (their enabled offer cards, without the
// organisation's name): the one with the lowest total for that amount and term. Same calculation as a sent offer.

interface Terms {
  ProductTypeID: number;
  Currency: string;
  MinAmt: number;
  MaxAmt: number | null;
  MinM: number;
  MaxM: number;
  Rate: number;
  FeePct: number;
  InsPct: number;
  PayType: string | null;
}

const TERMS = [3, 6, 12, 18, 24, 36, 48, 60, 84, 120, 180, 240, 300, 360];

const count = (x: Terms, amount: number, months: number) => {
  const fee = Math.round((amount * x.FeePct) / 100);
  const c = calcOffer({ amount, months, rate: x.Rate, fee, insMonth: Math.round((amount * x.InsPct) / 100), declining: isDeclining({ PayType: x.PayType }) });
  return c && { ...c, rate: x.Rate, extra: fee + c.insTotal };
};

export function Payments({ onStart }: { onStart: (s: Start) => void }) {
  const { productTypes, currencies } = useRefs();
  const terms = useQuery({ queryKey: ['public', 'offerTerms'], queryFn: () => api<Terms[]>('GET', '/public/stats/offerTerms'), staleTime: 60_000 }).data ?? [];
  const [ptId, setPtId] = useState(0);
  const [amt, setAmt] = useState({ amount: 5000, currency: 'GEL' });
  const [term, setTerm] = useState(12);
  const onAmount = useCallback((amount: number, currency: string) => setAmt({ amount, currency }), []);

  // only the loans that have terms to count with
  const loans = productTypes.filter((p) => terms.some((x) => x.ProductTypeID === p.ID));
  const pt = loans.find((p) => p.ID === ptId) ?? loans[0];
  if (!pt) return null;

  const fits = terms.filter((x) => x.ProductTypeID === pt.ID && x.Currency === amt.currency && amt.amount >= x.MinAmt && amt.amount <= (x.MaxAmt ?? Infinity));
  // the terms offered for this amount: the usual ones and the cards' own limits
  const months = [...new Set([...TERMS, ...fits.flatMap((x) => [x.MinM, x.MaxM])])].filter((m) => fits.some((x) => m >= x.MinM && m <= x.MaxM)).sort((a, b) => a - b);
  // the chosen term, or the nearest one there is
  const m = months.length ? months.reduce((a, b) => (Math.abs(b - term) < Math.abs(a - term) ? b : a)) : term;
  const best = fits
    .filter((x) => m >= x.MinM && m <= x.MaxM)
    .map((x) => count(x, amt.amount, m))
    .filter((c) => c !== null)
    .sort((a, b) => a.total - b.total)[0];
  const sym = currencies.find((c) => c.Code === amt.currency)?.Symbol ?? amt.currency;
  const money = (v: number) => `${fmt(v)} ${sym}`;

  return (
    <section className="pay" aria-labelledby="pay-title">
      <div className="wrap">
        <h2 className="sec-title" id="pay-title">
          {up(t('რამდენს გადაიხდი'))}
        </h2>
        <div className="pay-box">
          <div className="calc">
            <label htmlFor="payLoan">{t('სესხის ტიპი')}</label>
            <select id="payLoan" value={pt.ID} onChange={(e) => setPtId(Number(e.target.value))}>
              {loans.map((x) => (
                <option key={x.ID} value={x.ID}>
                  {n(x)}
                </option>
              ))}
            </select>
            <label>{t('თანხა')}</label>
            <AmountPicker key={pt.ID} pt={pt} amount={amt.amount} currency={amt.currency} onChange={onAmount} />
            <label htmlFor="payTerm">{t('ვადა')}</label>
            <select id="payTerm" value={m} disabled={!months.length} onChange={(e) => setTerm(Number(e.target.value))}>
              {(months.length ? months : [m]).map((x) => (
                <option key={x} value={x}>
                  {t(`${x} თვე`)}
                </option>
              ))}
            </select>
          </div>
          <div className="pay-res" aria-live="polite">
            {best ? (
              <>
                <p className="pay-month">
                  <span>{t('ყოველთვიური გადასახადი')}</span>
                  <b>{monthlyText(best, money)}</b>
                  {best.last < best.monthly && <small>{t('პირველი თვე → ბოლო თვე')}</small>}
                </p>
                <dl>
                  <dt>{t('ძირი')}</dt>
                  <dd>{money(amt.amount)}</dd>
                  <dt>{t('პროცენტი ჯამში')}</dt>
                  <dd>{money(best.interest)}</dd>
                  <dt>{t('დამატებითი ხარჯები')}</dt>
                  <dd>{money(best.extra)}</dd>
                  <dt className="total">{t('სულ გადასახდელი')}</dt>
                  <dd className="total">{money(best.total)}</dd>
                </dl>
                <p className="pay-note">
                  {t('წლიური განაკვეთი')} {best.rate}%, {t('ეფექტური პროცენტი')} {best.eff}%. {t('დამატებითი ხარჯები - საკომისიო და დაზღვევა. თანხები საორიენტაციოა და პარტნიორების ყველაზე ხელსაყრელი პირობით არის დათვლილი.')}
                </p>
              </>
            ) : (
              <p className="pay-none">{t('ამ თანხასა და ვალუტაზე პირობები ჯერ არ გვაქვს')}</p>
            )}
            <button type="button" className="btn btn-green" onClick={() => onStart({ productType: pt, ...amt })}>
              {t('შეავსე განაცხადი')}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
