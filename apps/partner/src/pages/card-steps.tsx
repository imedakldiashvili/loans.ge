import { isDeclining, monthlyText } from '@loans/shared';
import { Fragment, useState } from 'react';
import { curSym, fmt } from '../ui/ui';
import { cardTerms } from './apps';
import type { CardRow } from './products';

// What a customer pays at every step of the card's amount range, for one term. The step grows with the amount:
// 100 – 1 000 by 100, 1 000 – 10 000 by 1 000, 10 000 – 100 000 by 10 000 …
// The numbers are those of a sent offer (cardTerms), so the table and the offer always agree.

const TERMS = [3, 6, 12, 18, 24, 36, 48, 60, 84, 120, 180, 240, 300, 360];

/** The card's range cut at 100, 1 000, 10 000 …: every part with its own step and amounts (an amount on the border — in the lower part only). */
export const stepBands = (min: number, max: number) => {
  const out: { from: number; to: number; step: number; amounts: number[] }[] = [];
  let from = min > 0 ? min : Math.min(100, max);
  let step = 1;
  while (step * 10 <= from) step *= 10;
  for (; !out.length || from < max; step *= 10) {
    const to = Math.min(step * 10, max);
    const amounts = out.length ? [] : [from];
    for (let a = (Math.floor(from / step) + 1) * step; a < to; a += step) amounts.push(a);
    if (to > from) amounts.push(to);
    out.push({ from, to, step, amounts });
    from = to;
  }
  return out;
};

export function CardSteps({ k }: { k: CardRow }) {
  const v = k.Values as Record<string, number | undefined>;
  const min = v.MinAmt ?? 0;
  const max = v.MaxAmt ?? 0;
  const [term, setTerm] = useState(0);
  if (max <= 0 || max < min) return null;

  const card = { Values: k.Values as Record<string, number> };
  const minM = v.MinM ?? 1;
  const maxM = v.MaxM ?? 12;
  const terms = [...new Set([minM, ...TERMS.filter((m) => m > minM && m < maxM), maxM])];
  const months = terms.includes(term) ? term : terms.reduce((a, b) => (Math.abs(b - 12) < Math.abs(a - 12) ? b : a));
  const cur = curSym(k.Currency);
  const bands = stepBands(min, max).map((b) => ({ ...b, rows: b.amounts.map((a) => cardTerms(card, a, months)) }));

  return (
    <div className="steps">
      <div className="srow">
        <label>
          ვადა
          <select className="fsel" value={months} onChange={(e) => setTerm(Number(e.target.value))}>
            {terms.map((m) => (
              <option key={m} value={m}>
                {m} თვე
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="tw" tabIndex={0} role="region" aria-label="გადასახდელი თანხის ბიჯების მიხედვით">
        <table>
          <thead>
            <tr>
              <th scope="col">ძირი (სესხის თანხა), {cur}</th>
              <th scope="col">ყოველთვიური გადასახდელი, {cur}</th>
              <th scope="col">პროცენტი ჯამში, {cur}</th>
              <th scope="col">დამატებითი ხარჯები, {cur}</th>
              <th scope="col">ჯამში გადასახდელი, {cur}</th>
            </tr>
          </thead>
          <tbody>
            {bands.map((b) => (
              <Fragment key={b.from}>
                <tr className="band">
                  <th scope="rowgroup" colSpan={5}>
                    {b.from < b.to ? `${fmt(b.from)} - ${fmt(b.to)}` : fmt(b.to)} {cur}
                    {b.amounts.length > 1 && <span>ბიჯი {fmt(b.step)} {cur}</span>}
                  </th>
                </tr>
                {b.rows.map((r) => (
                  <tr key={r.amount}>
                    <th scope="row">{fmt(r.amount)}</th>
                    <td className="hi">{monthlyText(r.calc, fmt)}</td>
                    <td>{fmt(r.calc?.interest ?? 0)}</td>
                    <td>{fmt(r.fee + (r.calc?.insTotal ?? 0))}</td>
                    <td className="hi">{fmt(r.calc?.total ?? 0)}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        {months} თვეზე, {isDeclining(k.Values) ? 'კლებადი გადასახადით: პირველი თვის თანხა → ბოლო თვის' : 'თანაბარი ყოველთვიური გადასახადით (ანუიტეტი)'}. დამატებითი ხარჯები: საკომისიო და დაზღვევა მთელ ვადაზე.
      </small>
    </div>
  );
}
