import { useCallback, useEffect, useRef, useState } from 'react';
import { n, t, up } from '../i18n';
import { ProductType, useRefs } from '../session';
import type { Start } from './home';

// Home page: "ჩვენი პროდუქტები" — every enabled loan type as a card (picture, name, text) in a carousel.
// The cards come from the API's product types; a click starts the application with that loan (as the dialog does).
// Each loan has its photo in public/img/products/<code>.jpg (sources: SOURCES.md there); a loan without one
// gets a picture drawn here (theme colours, light and dark).

/** Short text under each loan's name, by product type code. */
const TEXTS: Record<string, string> = {
  consumer_loan: 'ნებისმიერი პირადი საჭიროებისთვის - ერთი განაცხადით მიიღე რამდენიმე ორგანიზაციის შეთავაზება.',
  quick_loan: 'მცირე თანხა მოკლე ვადით, მარტივი განაცხადით და სწრაფი პასუხით.',
  auto_loan: 'ახალი ან მეორადი ავტომობილის შესაძენად - შეადარე პირობები და აირჩიე საუკეთესო.',
  mortgage_loan: 'ბინის შეძენა, მშენებლობა ან რემონტი გრძელვადიანი დაფინანსებით.',
  business_loan: 'მცირე და საშუალო ბიზნესის განვითარებისთვის - საბრუნავი სახსრები და ინვესტიცია.',
  loan_refinancing: 'გადაიტანე არსებული სესხი უკეთეს პირობებზე და შეამცირე ყოველთვიური გადასახადი.',
  loan_consolidation: 'რამდენიმე სესხი - ერთ სესხად, ერთი ყოველთვიური გადასახადით.',
  credit_card: 'საკრედიტო ლიმიტი ყოველდღიური ხარჯებისთვის, საშეღავათო პერიოდით.',
};

const coin = (x: number, y: number, r = 11) => (
  <g key={`${x}-${y}`}>
    <circle cx={x} cy={y} r={r} className="pa-o" />
    <circle cx={x} cy={y} r={r - 4} className="pa-ol" />
  </g>
);

/** The pictures, 320 × 180, one per loan type. */
const ART: Record<string, JSX.Element> = {
  consumer_loan: (
    <>
      <rect x="0" y="146" width="320" height="34" className="pa-gs" />
      <rect x="92" y="58" width="96" height="92" rx="8" className="pa-g" />
      <path d="M116 58v-10a24 24 0 0 1 48 0v10" className="pa-line" />
      <rect x="104" y="78" width="72" height="8" rx="4" className="pa-bg" opacity=".5" />
      <rect x="170" y="86" width="72" height="64" rx="8" className="pa-o" />
      <path d="M188 86v-8a18 18 0 0 1 36 0v8" className="pa-line" />
      <rect x="182" y="104" width="48" height="6" rx="3" className="pa-bg" opacity=".5" />
      {coin(70, 134)}
      {coin(256, 128, 13)}
      {coin(272, 100, 9)}
    </>
  ),
  quick_loan: (
    <>
      <rect x="0" y="150" width="320" height="30" className="pa-gs" />
      <circle cx="160" cy="92" r="54" className="pa-bg" />
      <circle cx="160" cy="92" r="54" className="pa-line pa-thick" />
      <rect x="150" y="26" width="20" height="12" rx="3" className="pa-o" />
      <path d="M160 92V58M160 92l24 14" className="pa-line pa-thick pa-o-stroke" />
      <circle cx="160" cy="92" r="6" className="pa-o" />
      <path d="M40 70h46M28 92h50M44 114h40" className="pa-line pa-g-stroke" />
      <rect x="226" y="98" width="70" height="38" rx="5" className="pa-g" transform="rotate(-12 261 117)" />
      <circle cx="261" cy="117" r="9" className="pa-gs" transform="rotate(-12 261 117)" />
    </>
  ),
  auto_loan: (
    <>
      <rect x="0" y="142" width="320" height="38" className="pa-mute" />
      <path d="M30 160h40M110 160h40M190 160h40M270 160h30" className="pa-line pa-bg-stroke" />
      <path d="M62 126l20-34c4-7 10-10 18-10h92c8 0 14 3 19 9l29 35" className="pa-o" />
      <rect x="48" y="112" width="228" height="32" rx="12" className="pa-o" />
      <path d="M92 98l12-14h40v22H86zM156 84h36c4 0 8 2 10 5l12 17h-58z" className="pa-bg" />
      <circle cx="98" cy="144" r="20" className="pa-fg" />
      <circle cx="98" cy="144" r="8" className="pa-mute" />
      <circle cx="226" cy="144" r="20" className="pa-fg" />
      <circle cx="226" cy="144" r="8" className="pa-mute" />
      <rect x="258" y="118" width="16" height="8" rx="3" className="pa-amber" />
      <g transform="translate(250 30)">
        <circle cx="16" cy="16" r="16" className="pa-g" />
        <path d="M8 16h16M16 8v16" className="pa-line pa-bg-stroke" />
      </g>
    </>
  ),
  mortgage_loan: (
    <>
      <rect x="0" y="148" width="320" height="32" className="pa-gs" />
      <path d="M90 90l70-56 70 56" className="pa-o" />
      <rect x="104" y="84" width="112" height="66" className="pa-bg" />
      <path d="M104 84h112v66H104z" className="pa-line" />
      <path d="M84 92l76-62 76 62" className="pa-line pa-thick pa-o-stroke" />
      <rect x="146" y="112" width="28" height="38" rx="2" className="pa-g" />
      <rect x="116" y="98" width="22" height="20" rx="2" className="pa-os" />
      <rect x="182" y="98" width="22" height="20" rx="2" className="pa-os" />
      <rect x="192" y="40" width="12" height="26" className="pa-fg" />
      <circle cx="262" cy="112" r="26" className="pa-g" />
      <rect x="258" y="124" width="8" height="26" className="pa-fg" />
      <circle cx="56" cy="122" r="18" className="pa-g" opacity=".7" />
      <rect x="53" y="130" width="6" height="20" className="pa-fg" />
    </>
  ),
  business_loan: (
    <>
      <rect x="0" y="150" width="320" height="30" className="pa-gs" />
      <rect x="54" y="66" width="120" height="84" className="pa-bg" />
      <path d="M54 66h120v84H54z" className="pa-line" />
      <path d="M46 52h136l-8 22H54z" className="pa-o" />
      <path d="M62 74v8M86 74v8M110 74v8M134 74v8M158 74v8" className="pa-line pa-o-stroke" />
      <rect x="70" y="96" width="40" height="30" rx="2" className="pa-os" />
      <rect x="124" y="100" width="34" height="50" rx="2" className="pa-g" />
      <rect x="204" y="118" width="18" height="32" rx="2" className="pa-g" opacity=".5" />
      <rect x="230" y="98" width="18" height="52" rx="2" className="pa-g" opacity=".75" />
      <rect x="256" y="72" width="18" height="78" rx="2" className="pa-g" />
      <path d="M200 100l26-18 22 8 30-30" className="pa-line pa-thick pa-o-stroke" />
      <path d="M266 58h14v14" className="pa-line pa-thick pa-o-stroke" />
    </>
  ),
  loan_refinancing: (
    <>
      <rect x="0" y="150" width="320" height="30" className="pa-gs" />
      <rect x="56" y="40" width="80" height="104" rx="6" className="pa-bg" />
      <path d="M56 40h80v104H56z" className="pa-line" />
      <path d="M70 64h52M70 80h52M70 96h36" className="pa-line pa-mute-stroke" />
      <text x="96" y="132" className="pa-pct pa-o-text" textAnchor="middle">%</text>
      <rect x="184" y="40" width="80" height="104" rx="6" className="pa-bg" />
      <path d="M184 40h80v104h-80z" className="pa-line" />
      <path d="M198 64h52M198 80h52M198 96h36" className="pa-line pa-mute-stroke" />
      <text x="224" y="132" className="pa-pct pa-g-text" textAnchor="middle">%</text>
      <path d="M140 66q20-22 40 0" className="pa-line pa-thick pa-o-stroke" />
      <path d="M172 58l8 8-10 4" className="pa-line pa-thick pa-o-stroke" />
      <path d="M180 118q-20 22-40 0" className="pa-line pa-thick pa-g-stroke" />
      <path d="M148 126l-8-8 10-4" className="pa-line pa-thick pa-g-stroke" />
      <path d="M282 70v40M272 100l10 12 10-12" className="pa-line pa-thick pa-g-stroke" />
    </>
  ),
  loan_consolidation: (
    <>
      <rect x="0" y="150" width="320" height="30" className="pa-gs" />
      {coin(52, 46, 13)}
      {coin(52, 90, 13)}
      {coin(52, 134, 13)}
      <path d="M70 46q50 0 74 36M70 90h74M70 134q50 0 74-36" className="pa-line pa-mute-stroke pa-thick" />
      <path d="M150 74l14 16-14 16" className="pa-line pa-thick pa-o-stroke" />
      <ellipse cx="236" cy="136" rx="46" ry="12" className="pa-o" />
      <rect x="190" y="104" width="92" height="32" className="pa-o" />
      <ellipse cx="236" cy="104" rx="46" ry="12" className="pa-o" />
      <ellipse cx="236" cy="104" rx="36" ry="8" className="pa-ol" />
      <path d="M190 116h92M190 126h92" className="pa-line pa-bg-stroke" opacity=".6" />
      <circle cx="236" cy="56" r="20" className="pa-g" />
      <path d="M227 56l7 7 12-14" className="pa-line pa-thick pa-bg-stroke" />
    </>
  ),
  credit_card: (
    <>
      <rect x="0" y="150" width="320" height="30" className="pa-gs" />
      <rect x="62" y="36" width="160" height="100" rx="12" className="pa-g" transform="rotate(-8 142 86)" />
      <rect x="98" y="52" width="160" height="100" rx="12" className="pa-o" />
      <rect x="98" y="72" width="160" height="18" className="pa-fg" opacity=".85" />
      <rect x="114" y="102" width="30" height="22" rx="4" className="pa-amber" />
      <path d="M152 132h44M114 138h24" className="pa-line pa-bg-stroke" />
      <path d="M226 104a10 10 0 0 1 0 14M234 99a18 18 0 0 1 0 24" className="pa-line pa-bg-stroke" />
    </>
  ),
};

const GENERAL = (
  <>
    <rect x="0" y="150" width="320" height="30" className="pa-gs" />
    {coin(130, 120, 20)}
    {coin(176, 104, 24)}
    {coin(214, 128, 16)}
  </>
);

/** Loans with a photo (public/img/products/<code>.jpg). */
const PHOTOS = new Set(['consumer_loan', 'quick_loan', 'auto_loan', 'mortgage_loan', 'business_loan', 'loan_refinancing', 'loan_consolidation', 'credit_card']);

/** The card's picture: the loan's photo, or the drawing when it has none. */
function ProductImage({ code }: { code: string }) {
  return PHOTOS.has(code) ? <img className="product-photo" src={`/img/products/${code}.jpg`} alt="" width={800} height={450} loading="lazy" decoding="async" /> : <ProductArt code={code} />;
}

export function ProductArt({ code }: { code: string }) {
  return (
    <svg className="product-art" viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="320" height="180" className="pa-sky" />
      {ART[code] ?? GENERAL}
    </svg>
  );
}

/** Horizontal carousel on scroll-snap: arrows, page dots, keys ← →; a swipe is the native scroll. */
function useCarousel(count: number) {
  const track = useRef<HTMLUListElement>(null);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(0);

  const metrics = useCallback(() => {
    const el = track.current;
    const first = el?.firstElementChild as HTMLElement | null;
    if (!el || !first) return { per: 1, count: 1 };
    const per = Math.max(1, Math.floor((el.clientWidth + 1) / first.getBoundingClientRect().width));
    return { per, count: Math.max(1, Math.ceil(el.children.length / per)) };
  }, []);

  const sync = useCallback(() => {
    const el = track.current;
    if (!el) return;
    const { count } = metrics();
    const atEnd = el.scrollLeft >= el.scrollWidth - el.clientWidth - 4;
    setPages(count);
    setPage(atEnd ? count - 1 : Math.min(count - 1, Math.round(el.scrollLeft / el.clientWidth)));
  }, [metrics]);

  const goTo = useCallback(
    (p: number) => {
      const el = track.current;
      if (!el) return;
      const { per, count } = metrics();
      const to = ((p % count) + count) % count; // past the last page → the first, and back
      const item = el.children[to * per] as HTMLElement | undefined;
      el.scrollTo({ left: item ? item.offsetLeft - el.offsetLeft - parseFloat(getComputedStyle(el).paddingLeft) : 0 });
    },
    [metrics],
  );

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(sync);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    sync();
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
    // the list arrives after the first render (no track until then) — attach again when the cards change
  }, [sync, count]);

  return { track, pages, page, goTo };
}

const Arrow = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

export function ProductCarousel({ onStart }: { onStart: (s: Start) => void }) {
  const { productTypes } = useRefs();
  const { track, pages, page, goTo } = useCarousel(productTypes.length);
  if (!productTypes.length) return null;

  const start = (pt: ProductType) => onStart({ productType: pt, amount: Math.min(Math.max(5000, pt.MinAmount), pt.MaxAmount), currency: 'GEL' });

  return (
    <section className="products" aria-labelledby="products-title">
      <div className="wrap">
        <h2 className="sec-title" id="products-title">
          {up(t('ჩვენი პროდუქტები'))}
        </h2>
        <div className="car-stage">
          {pages > 1 && (
            <button type="button" className="car-btn car-prev" aria-label={t('წინა')} onClick={() => goTo(page - 1)}>
              <Arrow d="M15 6l-6 6 6 6" />
            </button>
          )}
          <ul
            className="car-track"
            ref={track}
            tabIndex={0}
            aria-label={t('სესხის პროდუქტები')}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault();
                goTo(page + (e.key === 'ArrowRight' ? 1 : -1));
              }
            }}
          >
            {productTypes.map((pt) => (
              <li key={pt.ID} className="car-item">
                <article className="product">
                  <div className="product-media">
                    <ProductImage code={pt.Code} />
                  </div>
                  <div className="product-body">
                    <h3>{n(pt)}</h3>
                    <p>{t(TEXTS[pt.Code] ?? 'შეავსე ერთი განაცხადი და მიიღე შეთავაზებები რამდენიმე საფინანსო ორგანიზაციისგან.')}</p>
                    <button type="button" className="btn btn-green" onClick={() => start(pt)}>
                      {t('შეავსე განაცხადი')}
                    </button>
                  </div>
                </article>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <button type="button" className="car-btn car-next" aria-label={t('შემდეგი')} onClick={() => goTo(page + 1)}>
              <Arrow d="M9 6l6 6-6 6" />
            </button>
          )}
        </div>
        {pages > 1 && (
          <div className="car-dots">
            {Array.from({ length: pages }, (_, i) => (
              <button key={i} type="button" aria-label={`${t('გვერდი')} ${i + 1} / ${pages}`} aria-current={i === page} onClick={() => goTo(i)} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
