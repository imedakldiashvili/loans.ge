import { lang, n, t, up } from '../i18n';
import { useQuery } from '@tanstack/react-query';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { CATEGORIES, OrgLogo, ProductType, useRefs } from '../session';
import { fmt } from '../ui';
import logo from '../logo.svg';
import { Payments } from './payments';
import { ProductCarousel } from './products';

// Home page (prototype hero, #how, products carousel, .advsec), quick form, partners / terms / about pages.

export interface Start {
  productType: ProductType;
  amount: number;
  currency: string;
}

const short = (n: number) => (n >= 1e6 ? `${n / 1e6}M` : n >= 1e3 ? `${n / 1e3}K` : String(n));

/** Amount range buttons, the amount with the currency, the slider and its ticks (prototype #quick) — the quick form and the wizard's first step. */
export function AmountPicker({ pt, amount, currency, onChange }: { pt?: ProductType; amount: number; currency: string; onChange: (amount: number, currency: string) => void }) {
  const { currencies } = useRefs();
  // ranges: min → 10×min, ten steps (moneymarket.ge); only ranges the product allows
  const ranges = (pt?.AmountRanges?.length ? pt.AmountRanges : [100, 1000, 10000]).filter((r) => !pt || r < pt.MaxAmount);
  // the range the amount falls in (the largest that starts at or under it)
  const [range, setRange] = useState(() => [...ranges].reverse().find((x) => x <= amount) ?? 1000);
  const [curOpen, setCurOpen] = useState(false);
  const curRef = useRef<HTMLDivElement>(null);

  const r = ranges.includes(range) ? range : ranges[Math.min(1, ranges.length - 1)] ?? 1000;
  // always the whole range, whatever the product: 100 → 1 000, 1 000 → 10 000, …
  const min = r;
  const max = r * 10;
  const ticks = Array.from({ length: 10 }, (_, i) => r * (i + 1));
  const v = Math.min(Math.max(amount, min), max);
  const p = max > min ? ((v - min) / (max - min)) * 100 : 0;
  const curs = currencies.length ? currencies : [{ ID: 0, Code: 'GEL', Symbol: '₾' }];
  const sym = curs.find((c) => c.Code === currency)?.Symbol ?? '₾';

  // the amount shown is always the one kept (outside the range it is pulled in)
  useEffect(() => {
    if (v !== amount) onChange(v, currency);
  }, [v, amount, currency, onChange]);
  useEffect(() => {
    const close = (e: MouseEvent) => !curRef.current?.contains(e.target as Node) && setCurOpen(false);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);

  return (
    <>
      <div className="amount">
        <div className="ranges">
          {ranges.map((x) => (
            <button
              key={x}
              type="button"
              className={x === r ? 'on' : ''}
              onClick={() => {
                setRange(x);
                onChange(x, currency);
              }}
            >
              {fmt(x)} +
            </button>
          ))}
        </div>
        <div className="box">
          <strong>{fmt(v)}</strong>
          <div className="cur" ref={curRef}>
            <button type="button" aria-haspopup="listbox" aria-expanded={curOpen} aria-label={t('ვალუტა')} onClick={() => setCurOpen(!curOpen)}>
              {sym}
            </button>
            {curOpen && (
              <ul role="listbox">
                {curs.map((c) => (
                  <li
                    key={c.Code}
                    role="option"
                    aria-selected={c.Code === currency}
                    onClick={() => {
                      onChange(v, c.Code);
                      setCurOpen(false);
                    }}
                  >
                    <b>{c.Symbol}</b> {t(({ GEL: 'ლარი', USD: 'დოლარი', EUR: 'ევრო' } as Record<string, string>)[c.Code] ?? c.Code)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
      <input type="range" min={min} max={max} step={Math.max(1, r / 10)} value={v} aria-label={t('თანხა')} style={{ ['--p' as string]: `${p}%` }} onChange={(e) => onChange(Number(e.target.value), currency)} />
      <div className="ticks">
        {ticks.map((x) => (
          <span key={x}>{short(x)}</span>
        ))}
      </div>
    </>
  );
}

/** Loan purpose, amount range + slider, currency → "შეავსე განაცხადი" (prototype #quick). */
export function QuickForm({ onSubmit, initial }: { onSubmit: (s: Start) => void; initial?: number }) {
  const { productTypes } = useRefs();
  const [ptId, setPtId] = useState<number | null>(initial ?? null);
  const pt = productTypes.find((p) => p.ID === ptId) ?? productTypes[0];
  const [amt, setAmt] = useState({ amount: 5000, currency: 'GEL' });
  const onAmount = useCallback((amount: number, currency: string) => setAmt({ amount, currency }), []);
  useEffect(() => {
    if (initial) setPtId(initial);
  }, [initial]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pt) onSubmit({ productType: pt, ...amt });
  };
  return (
    <form className="calc" aria-label={t('სესხის განაცხადი')} onSubmit={submit}>
      <select required aria-label={t('მიზნობრიობა')} value={pt?.ID ?? ''} onChange={(e) => setPtId(Number(e.target.value))}>
        {productTypes.map((x) => (
          <option key={x.ID} value={x.ID}>
            {n(x)}
          </option>
        ))}
      </select>
      <AmountPicker key={pt?.ID} pt={pt} amount={amt.amount} currency={amt.currency} onChange={onAmount} />
      <button type="submit" className="btn btn-green full" disabled={!pt}>
        {t('შეავსე განაცხადი')}
      </button>
    </form>
  );
}

/** The new-application dialog: the loans as a list — a click starts the application (the amount is its first step). */
export function ProductPick({ onPick, initial }: { onPick: (pt: ProductType) => void; initial?: number }) {
  const { productTypes } = useRefs();
  return (
    <div className="pt-pick" role="list">
      {productTypes.map((x) => (
        <button key={x.ID} type="button" role="listitem" className={x.ID === initial ? 'on' : ''} onClick={() => onPick(x)}>
          <span>{n(x)}</span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 6l6 6-6 6" />
          </svg>
        </button>
      ))}
    </div>
  );
}

type Stats = { Applications: number; Customers: number; Organizations: number };

/** The numbers: applications, users, partner organisations. */
function HeroStats({ stats }: { stats?: Stats }) {
  return (
    <div className="stats">
      <div className="stat">
        <i>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
            <path d="M14 3v6h6M9 13h6M9 17h6" />
          </svg>
        </i>
        <b>{fmt(stats?.Applications ?? 0)}</b>
        <span>
          {t('შევსებული')}
          <br />
          {lang() === 'en' ? 'applications' : 'განაცხადი'}
        </span>
      </div>
      <div className="stat">
        <i>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="9" cy="8" r="3.5" />
            <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
            <circle cx="17" cy="9" r="2.5" />
            <path d="M15.5 20h6a5 5 0 0 0-4-4.8" />
          </svg>
        </i>
        <b>{fmt(stats?.Customers ?? 0)}</b>
        <span>
          {t('რეგისტრირებული')}
          <br />
          {lang() === 'en' ? 'users' : 'მომხმარებელი'}
        </span>
      </div>
      <div className="stat">
        <i>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 21h18M5 21V7l7-4 7 4v14" />
            <path d="M9 21v-4h6v4M9 11h2M13 11h2M9 15h2M13 15h2" />
          </svg>
        </i>
        <b>{fmt(stats?.Organizations ?? 0)}</b>
        <span>
          {t('პარტნიორი')}
          <br />
          {t('ორგანიზაცია')}
        </span>
      </div>
    </div>
  );
}

/** The hero's left side: title, text, then the numbers. */
function HeroText({ stats }: { stats?: Stats }) {
  return (
    <div className="hero-text">
      <h1>{up(t('აირჩიე სესხი საუკეთესო პირობებით'))}</h1>
      <p>{t('შეავსე ერთი განაცხადი და მიიღე შეთავაზებები რამდენიმე საფინანსო ორგანიზაციისგან. შეადარე პროცენტი, ვადა და ყოველთვიური გადასახადი ერთ გვერდზე.')}</p>
      <HeroStats stats={stats} />
    </div>
  );
}

export function Home({ onStart, onNew, purpose }: { onStart: (s: Start) => void; onNew: () => void; purpose?: number }) {
  const stats = useQuery({ queryKey: ['public', 'stats'], queryFn: () => api<{ Applications: number; Customers: number; Organizations: number }>('GET', '/public/stats/summary'), staleTime: 60_000 }).data;
  return (
    <>
      {/* the hero with the fields — hidden for now (the one below opens the dialog instead); kept to bring back */}
      <section className="hero" hidden>
        <div className="wrap">
          <HeroText stats={stats} />
          <div className="hero-side">
            <QuickForm onSubmit={onStart} initial={purpose} />
          </div>
        </div>
      </section>
      {/* the same section, the new design to compare: no fields — the button opens the "new application" dialog (as in the cabinet) */}
      <section className="hero hero-alt">
        {/* left: the title and the text, the numbers under them; right: the logo and the button under it — the bottoms level */}
        <div className="wrap">
          <div className="ha-text">
            <h1>{up(t('აირჩიე სესხი საუკეთესო პირობებით'))}</h1>
            <p>{t('შეავსე ერთი განაცხადი და მიიღე შეთავაზებები რამდენიმე საფინანსო ორგანიზაციისგან. შეადარე პროცენტი, ვადა და ყოველთვიური გადასახადი ერთ გვერდზე.')}</p>
          </div>
          {/* the right side: the logo right above the button, at the bottom (level with the numbers) */}
          <div className="ha-side">
            <div className="hero-logo">
              <img src={logo} alt="" width={120} height={111} />
              <b>
                Loans<span>.ge</span>
              </b>
            </div>
            <button type="button" className="btn btn-green hero-go" onClick={onNew}>
              {t('შეავსე განაცხადი')}
            </button>
          </div>
          <div className="ha-stats">
            <HeroStats stats={stats} />
          </div>
        </div>
      </section>
      {/* every loan with its picture and text, in a carousel, right under the hero; a card starts the application with that loan */}
      <ProductCarousel onStart={onStart} />
      <section id="how">
        <div className="wrap">
          <h2 className="sec-title">{up(t('აირჩიე საუკეთესო შეთავაზება'))}</h2>
          <div className="steps">
            <article className="step">
              <div className="num n1">01</div>
              <h3>{t('შეავსე განაცხადი')}</h3>
              <p>{t('შეავსე განაცხადი, აირჩიე სასურველი ორგანიზაციები და მიიღე ონლაინ შეთავაზებები')}</p>
            </article>
            <article className="step">
              <div className="num n2">02</div>
              <h3>{t('აირჩიე საუკეთესო')}</h3>
              <p>{t('შეადარე შეთავაზებები და დაეთანხმე შენთვის სასურველ პირობებს')}</p>
            </article>
          </div>
        </div>
      </section>
      <Payments onStart={onStart} />
      <section className="advsec">
        <div className="wrap">
          <h2 className="sec-title">{up(t('უპირატესობები'))}</h2>
          <div className="adv">
            <div>
              <h3>{t('აირჩიე საუკეთესო')}</h3>
              <p>{t('გაწვდით შენი მოთხოვნის შესაბამის ყველა შეთავაზებას. შენ თვითონ ადარებ და ირჩევ შენთვის ყველაზე მისაღებ პირობებს.')}</p>
            </div>
            <div>
              <h3>{t('დაზოგე დრო')}</h3>
              <p>{t('სრულიად ციფრული პროცესი, არანაირი ბიუროკრატია და დამატებითი დანახარჯები. ერთი განაცხადი - რამდენიმე შეთავაზება.')}</p>
            </div>
            <div>
              <h3>{t('შენი ერთგული პარტნიორი')}</h3>
              <p>{t('გვსურს გრძელვადიანი პარტნიორობა. ამიტომ მუდმივად ვეძებთ შენთვის საუკეთესო წინადადებებს და გაძლევთ არჩევანის მეტ თავისუფლებას.')}</p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

const CAT_ICONS: Record<string, JSX.Element> = {
  bank: <path d="M3 10l9-6 9 6M5 10v9M9 10v9M15 10v9M19 10v9M3 19h18" />,
  mfo: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v10M9.5 9.5h3.75a1.75 1.75 0 0 1 0 3.5H10.5a1.75 1.75 0 0 0 0 3.5h4" />
    </>
  ),
  leasing: (
    <>
      <path d="M5 17h14l1-6-2-5H6L4 11z" />
      <circle cx="7.5" cy="17" r="2" />
      <circle cx="16.5" cy="17" r="2" />
    </>
  ),
  lender: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M7 12h.01M17 12h.01" />
    </>
  ),
};

export function PartnersPage() {
  const { organizations } = useRefs();
  const partners = organizations.filter((o) => o.IsPartner);
  return (
    <section className="partners">
      <div className="wrap">
        <h2 className="sec-title">{up(t('პარტნიორი ორგანიზაციები'))}</h2>
        <div className="cats">
          {CATEGORIES.map(([cat, label]) => {
            const list = partners.filter((o) => o.Category === cat);
            if (!list.length) return null;
            return (
              <article key={cat} className="cat">
                <header>
                  <i>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      {CAT_ICONS[cat]}
                    </svg>
                  </i>
                  <h3>{t(label)}</h3>
                  <b>{list.length}</b>
                </header>
                <ul>
                  {list.map((o) => (
                    <li key={o.ID}>
                      <OrgLogo org={o} />
                      {n(o)}
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export const TermsPage = () => (
  <section className="partners page-text">
    <div className="wrap">
      <h2 className="sec-title">{up(t('საიტის წესები'))}</h2>
      <div className="page-body">
        <h3>{t('1. ზოგადი დებულებები')}</h3>
        <p>{t('loans.ge არის საინფორმაციო პლატფორმა, რომელიც მომხმარებელს ეხმარება სესხის შეთავაზებების შედარებასა და განაცხადის ერთდროულად რამდენიმე ორგანიზაციაში გაგზავნაში. საიტი თავად სესხს არ გასცემს.')}</p>
        <h3>{t('2. განაცხადის გაგზავნა')}</h3>
        <p>{t('განაცხადის შევსებით მომხმარებელი ადასტურებს, რომ მითითებული მონაცემები ზუსტია და თანახმაა, ისინი გადაეცეს მის მიერ არჩეულ პარტნიორ ორგანიზაციებს.')}</p>
        <h3>{t('3. პერსონალური მონაცემები')}</h3>
        <p>{t('მონაცემები მუშავდება მხოლოდ სესხის შეთავაზების მომზადების მიზნით და ინახება კანონმდებლობით დადგენილი წესით. მომხმარებელს ნებისმიერ დროს შეუძლია მონაცემების წაშლის მოთხოვნა.')}</p>
        <h3>{t('4. პასუხისმგებლობა')}</h3>
        <p>{t('სესხის საბოლოო პირობებს განსაზღვრავს გამცემი ორგანიზაცია. loans.ge არ არის პასუხისმგებელი პარტნიორის გადაწყვეტილებაზე ან შეთავაზების პირობების ცვლილებაზე.')}</p>
      </div>
    </div>
  </section>
);

export const AboutPage = () => (
  <section className="partners page-text">
    <div className="wrap">
      <h2 className="sec-title">{up(t('ჩვენს შესახებ'))}</h2>
      <div className="page-body">
        <p>{t('loans.ge არის სესხების შედარების პლატფორმა, სადაც ერთი განაცხადით რამდენიმე ბანკიდან, მიკროსაფინანსო და სალიზინგო ორგანიზაციიდან იღებ შეთავაზებებს და ირჩევ საუკეთესოს.')}</p>
        <h3>{t('როგორ ვმუშაობთ')}</h3>
        <p>{t('შენ ავსებ ერთ განაცხადს, ჩვენ ვუგზავნით მას შენ მიერ არჩეულ ორგანიზაციებს, ისინი კი კაბინეტში გიგზავნიან კონკრეტულ შეთავაზებებს - თანხით, ვადით და პროცენტით. შედარება და არჩევა შენზეა.')}</p>
        <h3>{t('რატომ loans.ge')}</h3>
        <p>{t('უფასოა მომხმარებლისთვის, ზოგავს დროს და გაძლევს რეალურ არჩევანს - შეთავაზებები ერთ ადგილას, გამჭვირვალე პირობებით.')}</p>
        <h3>{t('კონტაქტი')}</h3>
        <p>
          <b>+995 599 919 444</b> · <b>info@loans.ge</b>
        </p>
      </div>
    </div>
  </section>
);
