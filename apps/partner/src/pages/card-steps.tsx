import { isDeclining, monthlyText } from '@loans/shared';
import { useState } from 'react';
import { curSym, fmt } from '../ui/ui';
import { cardTerms } from './apps';
import type { CardRow } from './products';

// What a customer pays at every step of the card's amount range (1 000, 2 000 … 10 000), for one term.
// The numbers are those of a sent offer (cardTerms), so the table and the offer always agree.

const MAX_ROWS = 60;
const TERMS = [3, 6, 12, 18, 24, 36, 48, 60, 84, 120, 180, 240, 300, 360];

/** Round steps (1, 2, 5 × 10ⁿ) that divide the range into 2–60 parts. */
export const stepChoices = (min: number, max: number) => {
  const out: number[] = [];
  for (let p = 1; p <= max; p *= 10) for (const m of [1, 2, 5]) if ((max - min) / (m * p) <= MAX_ROWS && (max - min) / (m * p) >= 2) out.push(m * p);
  return out;
};
/** The range's ends and the round amounts between them. */
export const stepAmounts = (min: number, max: number, step: number) => {
  const out = [min];
  if (step > 0) for (let a = (Math.floor(min / step) + 1) * step; a < max; a += step) out.push(a);
  if (max > min) out.push(max);
  return out;
};

export function CardSteps({ k }: { k: CardRow }) {
  const v = k.Values as Record<string, number | undefined>;
  const min = v.MinAmt ?? 0;
  const max = v.MaxAmt ?? 0;
  const [step, setStep] = useState(0);
  const [term, setTerm] = useState(0);
  if (max <= 0 || max < min) return null;

  const card = { Values: k.Values as Record<string, number> };
  const steps = stepChoices(min, max);
  // about ten rows until another step is chosen
  const st = steps.includes(step) ? step : steps.find((s) => (max - min) / s <= 10) ?? steps.at(-1) ?? 0;
  const minM = v.MinM ?? 1;
  const maxM = v.MaxM ?? 12;
  const terms = [...new Set([minM, ...TERMS.filter((m) => m > minM && m < maxM), maxM])];
  const months = terms.includes(term) ? term : terms.reduce((a, b) => (Math.abs(b - 12) < Math.abs(a - 12) ? b : a));
  const cur = curSym(k.Currency);
  const rows = stepAmounts(min, max, st).filter((a) => a > 0).map((a) => cardTerms(card, a, months));

  return (
    <div className="steps">
      <div className="srow">
        {steps.length > 0 && (
          <label>
            თანხის ბიჯი
            <select className="fsel" value={st} onChange={(e) => setStep(Number(e.target.value))}>
              {steps.map((s) => (
                <option key={s} value={s}>
                  {fmt(s)} {cur}
                </option>
              ))}
            </select>
          </label>
        )}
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
              <th scope="col">პროცენტი და ხარჯები, {cur}</th>
              <th scope="col">ჯამში გადასახდელი, {cur}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.amount}>
                <th scope="row">{fmt(r.amount)}</th>
                <td className="hi">{monthlyText(r.calc, fmt)}</td>
                <td>{fmt(r.calc?.costTotal ?? 0)}</td>
                <td className="hi">{fmt(r.calc?.total ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        {months} თვეზე, {isDeclining(k.Values) ? 'კლებადი გადასახადით: პირველი თვის თანხა → ბოლო თვის' : 'თანაბარი ყოველთვიური გადასახადით (ანუიტეტი)'}. ხარჯებში შედის საკომისიო და დაზღვევა.
      </small>
    </div>
  );
}
