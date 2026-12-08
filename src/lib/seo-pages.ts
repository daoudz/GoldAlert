/**
 * Build-time prerendered SEO & clean-route pages for GoldAlert (https://goldalert.live):
 *   - English Home page (/)
 *   - Clean app route pages (/zakat/, /advice/, /alerts/, /chart/)
 *   - Arabic Saudi gold-price SEO pages (/ar/, /ar/saudi/*)
 *   - Custom branded 404.html, sitemap.xml, and robots.txt
 *
 * Pure TypeScript (no DOM or fs imports) so Node tests and Vite builds can share it.
 */
import type { Karat, Unit } from './types.ts';
import { convert, SHOP_VAT_RATE } from './units.ts';
import { formatMoney, timeAgo } from './format.ts';
import { NISAB_GRAMS } from './zakat.ts';

export const SITE_ORIGIN = 'https://goldalert.live';
export const OG_IMAGE_URL = `${SITE_ORIGIN}/og-image.png`;
export const OG_IMAGE_AR_URL = `${SITE_ORIGIN}/og-image-ar.png`;
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;
export const OG_IMAGE_ALT_EN = 'GoldAlert — Live gold prices in SAR and Arabic';
export const OG_IMAGE_ALT_AR = 'GoldAlert — أسعار الذهب اليوم في السعودية بالريال السعودي';

export interface SeoPageDef {
  path: string;
  outFile: string;
  kind: 'home' | 'karat' | 'city';
  karat?: 24 | 22 | 21 | 18;
  cityAr?: string;
  citySlug?: string;
  navLabel: string;
  title: string;
  h1: string;
  description: string;
  intro: string;
}

export interface AppRoutePageDef {
  slug: 'zakat' | 'advice' | 'alerts' | 'chart';
  path: string;
  outFile: string;
  navLabel: string;
  title: string;
  h1: string;
  description: string;
  summary: string;
  bullets: readonly string[];
  priority: string;
}

export interface SeoPriceSnapshot {
  usdPerOz: number;
  sarRate: number;
  updatedAtMs: number;
  source: string;
}

export interface AppBundleTags {
  scriptTag: string;
  preloadTags?: string[];
  styleTag: string;
  manifestTag: string;
}

export function validatePriceSnapshot(snap: SeoPriceSnapshot): void {
  if (!Number.isFinite(snap.usdPerOz) || snap.usdPerOz <= 100 || snap.usdPerOz >= 100_000) {
    throw new Error(`Invalid spot gold price in snapshot: ${snap.usdPerOz}`);
  }
  if (!Number.isFinite(snap.sarRate) || snap.sarRate <= 0 || snap.sarRate >= 100) {
    throw new Error(`Invalid SAR exchange rate in snapshot: ${snap.sarRate}`);
  }
  if (!Number.isFinite(snap.updatedAtMs) || snap.updatedAtMs <= 0) {
    throw new Error(`Invalid updatedAtMs in snapshot: ${snap.updatedAtMs}`);
  }
  if (!snap.source || !snap.source.trim()) {
    throw new Error('Missing price source in snapshot');
  }
}

/** ISO 8601 UTC timestamp without milliseconds, e.g. 2026-12-08T05:07:00Z */
export function formatUtcIso(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Human-readable UTC timestamp, e.g. 2026-12-08 05:07 UTC */
export function formatUtcDisplay(ms: number): string {
  const iso = formatUtcIso(ms);
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

const KARAT_META: { karat: 24 | 22 | 21 | 18; slug: string; noteAr: string; noteEn: string }[] = [
  {
    karat: 24,
    slug: '24k',
    noteAr: 'ذهب خالص عيار 24 (نقاء 99.9%) للسبائك والعملات الذهبية والادخار.',
    noteEn: 'Pure gold (99.9%) for bullion bars, coins, and Zakat nisab reference.',
  },
  {
    karat: 22,
    slug: '22k',
    noteAr: 'ذهب عيار 22 (نقاء 91.6%) الشائع في العملات والمجوهرات الخليجية.',
    noteEn: 'Traditional high-purity gold (91.6%) popular across Gulf jewelry.',
  },
  {
    karat: 21,
    slug: '21k',
    noteAr: 'ذهب عيار 21 (نقاء 87.5%) العيار الأكثر تداولاً في أسواق الذهب السعودية.',
    noteEn: 'The most widely traded jewelry karat (87.5%) in Saudi gold markets.',
  },
  {
    karat: 18,
    slug: '18k',
    noteAr: 'ذهب عيار 18 (نقاء 75.0%) المفضل للمجوهرات العصرية والأحجار الكريمة.',
    noteEn: 'Modern fine jewelry alloy (75.0%) ideal for everyday wear and gemstones.',
  },
];

const CITIES: { slug: string; nameAr: string; marketNote: string }[] = [
  {
    slug: 'riyadh',
    nameAr: 'الرياض',
    marketNote:
      'تُحدّث أسعار الذهب في الرياض (سوق الثميري وطيبة والعليا) لحظياً استناداً إلى السعر العالمي للأونصة بالريال السعودي، مع إضافة المصنعية وضريبة القيمة المضافة 15% عند الشراء من المحلات.',
  },
  {
    slug: 'jeddah',
    nameAr: 'جدة',
    marketNote:
      'يعرض هذا الدليل سعر جرام الذهب المباشر في جدة (سوق اليمامة والبلد والكندرة) بالريال السعودي لجميع الأعيرة 24 و22 و21 و18 قبل المصنعية والضريبة.',
  },
  {
    slug: 'dammam',
    nameAr: 'الدمام',
    marketNote:
      'تابع سعر الذهب اليوم في الدمام والمنطقة الشرقية بالريال السعودي لحظة بلحظة، وقارن السعر العالمي الفوري مع التكلفة التقديرية شاملة الضريبة 15%.',
  },
  {
    slug: 'makkah',
    nameAr: 'مكة المكرمة',
    marketNote:
      'أسعار الذهب اليوم في مكة المكرمة بالريال السعودي لجميع الأعيرة للزوار والمقيمين، محدثة تلقائياً من السعر العالمي المباشر دون مصنعية.',
  },
  {
    slug: 'madinah',
    nameAr: 'المدينة المنورة',
    marketNote:
      'تعرّف على سعر جرام الذهب اليوم في المدينة المنورة بالريال السعودي لعيار 24 و22 و21 و18 مع حاسبة الزكاة وتنبيهات الأسعار المجانية.',
  },
];

export const SEO_PAGES: readonly SeoPageDef[] = [
  {
    path: '/ar/',
    outFile: 'ar/index.html',
    kind: 'home',
    navLabel: 'السعودية',
    title: 'سعر الذهب اليوم في السعودية بالريال السعودي | GoldAlert',
    h1: 'سعر الذهب اليوم في السعودية',
    description:
      'تابع سعر الذهب اليوم في السعودية بالريال السعودي لحظة بلحظة لعيار 24 و22 و21 و18، مع السعر المباشر للأونصة وحاسبة الزكاة وتنبيهات الأسعار.',
    intro:
      'سعر جرام الذهب المباشر في المملكة العربية السعودية بالريال السعودي لجميع الأعيرة، يتم تحديثه تلقائياً من نفس مصدر السعر العالمي المعتمد في تطبيق GoldAlert.',
  },
  ...KARAT_META.map(
    (k): SeoPageDef => ({
      path: `/ar/saudi/${k.slug}/`,
      outFile: `ar/saudi/${k.slug}/index.html`,
      kind: 'karat',
      karat: k.karat,
      navLabel: `عيار ${k.karat}`,
      title: `سعر الذهب عيار ${k.karat} اليوم في السعودية بالريال | GoldAlert`,
      h1: `سعر الذهب عيار ${k.karat} اليوم في السعودية`,
      description: `سعر جرام الذهب عيار ${k.karat} اليوم في السعودية بالريال السعودي مع جدول الأوزان (1 جم، 10 جم، 50 جم، أونصة، تولة) والسعر التقديري شامل الضريبة 15%.`,
      intro: k.noteAr,
    }),
  ),
  ...CITIES.map(
    (c): SeoPageDef => ({
      path: `/ar/saudi/${c.slug}/`,
      outFile: `ar/saudi/${c.slug}/index.html`,
      kind: 'city',
      cityAr: c.nameAr,
      citySlug: c.slug,
      navLabel: c.nameAr,
      title: `سعر الذهب اليوم في ${c.nameAr} بالريال السعودي | GoldAlert`,
      h1: `سعر الذهب اليوم في ${c.nameAr}`,
      description: `سعر جرام الذهب اليوم في ${c.nameAr} بالريال السعودي لعيار 24 و22 و21 و18 لحظة بلحظة، مع السعر قبل المصنعية والتكلفة التقديرية شاملة الضريبة 15%.`,
      intro: c.marketNote,
    }),
  ),
];

export const APP_ROUTE_PAGES: readonly AppRoutePageDef[] = [
  {
    slug: 'zakat',
    path: '/zakat/',
    outFile: 'zakat/index.html',
    navLabel: 'Zakat',
    title: 'Gold Zakat Calculator in SAR (85g Nisab, 2.5%) | GoldAlert',
    h1: 'Gold Zakat Calculator in Saudi Arabia (SAR)',
    description:
      'Calculate gold Zakat in Saudi Riyals using the live 24K gold price, 85g pure gold nisab threshold, 2.5% rate, and 24K/22K/21K/18K purity conversion.',
    summary:
      'Enter your 24K, 22K, 21K, and 18K gold holdings in grams to convert them into pure 24K gold equivalents, compare against the 85-gram nisab threshold, and compute your 2.5% annual Zakat due in SAR and pure grams.',
    bullets: [
      'Uses exact purity factors: 24K (100%), 22K (91.6%), 21K (87.5%), and 18K (75.0%).',
      'Compares total pure gold weight against the 85 g pure 24K gold nisab threshold.',
      'Calculates 2.5% Zakat due in Saudi Riyals (SAR) and pure grams using the live spot rate.',
    ],
    priority: '0.90',
  },
  {
    slug: 'advice',
    path: '/advice/',
    outFile: 'advice/index.html',
    navLabel: 'Advice',
    title: 'Gold Buy & Sell Advice and 7-Day Forecast | GoldAlert',
    h1: 'Gold Buy & Sell Advice and 7-Day Forecast',
    description:
      'Simple gold buy, hold, and sell signals with a 7-day price forecast, RSI, moving averages, support and resistance targets in SAR and USD.',
    summary:
      'GoldAlert combines daily trend structure (SMA20, SMA50, SMA200), RSI momentum, Bollinger band position, and a 7-day Holt forecast into a plain-language buy, wait, or sell score with clear target zones.',
    bullets: [
      'Plain-language timing signal backed by five transparent technical factors.',
      'Actionable buy-below and sell-above price targets scaled to your chosen currency and karat.',
      '7-day projected price range and historical weekday timing patterns.',
    ],
    priority: '0.90',
  },
  {
    slug: 'alerts',
    path: '/alerts/',
    outFile: 'alerts/index.html',
    navLabel: 'Alerts',
    title: 'Gold Price Alerts in SAR & USD (Push & Browser) | GoldAlert',
    h1: 'Gold Price Alerts in SAR & USD',
    description:
      'Set free gold price alerts for custom buy/sell targets, big daily percentage moves, and signal changes in SAR or USD via browser or ntfy phone push.',
    summary:
      'Never miss a dip or spike in gold prices. Set custom target alerts in SAR or USD per gram, ounce, or tola, get notified on big daily moves, or connect a private ntfy.sh topic for 24/7 phone push notifications.',
    bullets: [
      'Custom target alerts when 24K, 22K, 21K, or 18K gold drops below or rises above your price.',
      'Automatic big-move and buy/sell signal change notifications.',
      'Works in your browser or on Android and iPhone via ntfy.sh push alerts.',
    ],
    priority: '0.85',
  },
  {
    slug: 'chart',
    path: '/chart/',
    outFile: 'chart/index.html',
    navLabel: 'Chart',
    title: 'Live Gold Price Chart in SAR & USD (1D to ALL) | GoldAlert',
    h1: 'Live Gold Price Chart in SAR & USD',
    description:
      'Interactive gold price chart in SAR and USD across 1D, 1W, 1M, 3M, 1Y, and ALL timeframes with area/candlesticks, moving averages, and forecast overlay.',
    summary:
      'Track intraday and multi-year gold price history from a single consistent PAXG-USD feed converted into SAR per gram, ounce, or tola, with interactive line and candlestick charts and technical overlays.',
    bullets: [
      'Switch smoothly between 1D, 1W, 1M, 3M, 1Y, and ALL historical timeframes.',
      'Toggle area or candlestick views, SMA20/SMA50 trend lines, Bollinger bands, and 7-day forecast.',
      'Synchronized live price ticks so chart returns match the home dashboard.',
    ],
    priority: '0.90',
  },
];

export const ENGLISH_HOME_INTRO =
  'GoldAlert tracks live gold prices today in Saudi Arabia in Saudi Riyals (SAR) and US Dollars (USD) across 24K, 22K, 21K, and 18K purities. Market spot quotes come directly from live PAXG-USD exchange feeds and convert into SAR per gram, ounce, and tola without hidden markups, giving buyers and savers an accurate benchmark before visiting gold shops in Riyadh, Jeddah, Dammam, Makkah, or Madinah. Alongside the live spot rates below, you can estimate 15% VAT and making charges, calculate annual gold Zakat against the 85-gram pure gold nisab threshold, review automated buy or sell timing signals with a 7-day forecast, and set free instant price alerts for big market moves.';

function esc(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtSar(
  usdPerOz: number,
  sarRate: number,
  unit: Unit,
  karat: Karat,
  mult = 1,
  vat = false,
  lang: 'ar' | 'en' = 'ar',
): string {
  const base = convert(usdPerOz, sarRate, unit, karat) * mult;
  const val = vat ? base * (1 + SHOP_VAT_RATE) : base;
  return formatMoney(val, 'SAR', false, lang);
}

const CRITICAL_CSS = `:root,[data-theme='dark']{--bg:#0b0e11;--bg2:#12161c;--card:#161a1f;--card2:#1e2329;--border:#2b3139;--text:#eaecef;--text2:#b7bdc6;--muted:#848e9c;--gold:#f0b90b;--green:#0ecb81;--shadow:0 8px 24px rgba(0,0,0,.35);color-scheme:dark}[data-theme='light']{--bg:#f5f5f7;--bg2:#fff;--card:#fff;--card2:#f3f4f6;--border:#e6e8ea;--text:#1e2329;--text2:#474d57;--muted:#707a8a;--gold:#c99400;--green:#03a66d;--shadow:0 6px 20px rgba(0,0,0,.06);color-scheme:light}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--text);font-family:'Segoe UI',Tahoma,Arial,'Noto Sans Arabic',sans-serif;font-size:15px;line-height:1.55;-webkit-font-smoothing:antialiased}
a{color:var(--gold);text-decoration:none}a:hover{text-decoration:underline}
.top{position:sticky;top:0;z-index:10;background:var(--bg2);border-bottom:1px solid var(--border);padding:10px 16px}
.top-in{max-width:980px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.brand{display:flex;align-items:center;gap:8px;color:var(--text);font-size:18px;font-weight:700}.brand b{color:var(--gold)}
.nav-cta{display:inline-flex;align-items:center;gap:6px;background:var(--gold);color:#1e2329;font-weight:800;font-size:13px;padding:7px 13px;border-radius:999px}
.wrap{max-width:980px;margin:0 auto;padding:16px}
.crumbs{font-size:12.5px;color:var(--muted);margin-bottom:10px;display:flex;gap:6px;flex-wrap:wrap}
.grid{display:grid;grid-template-columns:1fr;gap:14px}
@media(min-width:820px){.grid{grid-template-columns:1.1fr .9fr;align-items:start}}
.card{background:var(--card);border:1px solid var(--border);border-radius:16px;padding:16px;box-shadow:var(--shadow);margin-bottom:14px}
.hero{background:radial-gradient(120% 80% at 0% 0%,color-mix(in srgb,var(--gold) 15%,transparent),transparent 60%),var(--card)}
.hero-top{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px;color:var(--muted)}
.live{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;font-weight:700;color:var(--green);background:color-mix(in srgb,var(--green) 14%,transparent);padding:3px 9px;border-radius:999px}
.live i{width:7px;height:7px;border-radius:50%;background:currentColor;display:inline-block}
h1{font-size:clamp(22px,4.5vw,30px);margin:8px 0 6px;line-height:1.3}
h2{font-size:16px;margin:0 0 10px;font-weight:700}
.price{font-size:clamp(32px,8vw,46px);font-weight:800;color:var(--gold);margin:8px 0 4px;font-variant-numeric:tabular-nums}
.sub{color:var(--text2);font-size:14px;margin:0 0 10px}
.meta{font-size:12px;color:var(--muted)}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{padding:10px 6px;border-top:1px solid var(--border);text-align:start;font-size:14px}
tr:first-child th,tr:first-child td{border-top:none}
.num{text-align:end;font-weight:700;white-space:nowrap}
.kbadge{display:inline-block;min-width:44px;text-align:center;font-weight:800;font-size:12.5px;color:#1e2329;background:linear-gradient(135deg,#ffe08a,#f0b90b 60%,#c99400);border-radius:8px;padding:3px 6px}
.hl td{background:color-mix(in srgb,var(--gold) 8%,transparent)}
.pills{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.pill{background:var(--card2);border:1px solid var(--border);color:var(--text);padding:7px 12px;border-radius:10px;font-size:13px;font-weight:600}
.pill.on{border-color:var(--gold);color:var(--gold)}
.btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.btn{background:var(--card2);border:1px solid var(--border);color:var(--text);padding:8px 13px;border-radius:10px;font-size:13px;font-weight:700}
.btn-p{background:var(--gold);border-color:var(--gold);color:#1e2329}
.note{font-size:12.5px;color:var(--muted);background:var(--card2);border-radius:12px;padding:10px 12px;margin-top:10px}
.foot{text-align:center;color:var(--muted);font-size:12.5px;padding:14px 8px 26px}`;

function karatRowsHtml(page: SeoPageDef, snap: SeoPriceSnapshot): string {
  const karats: Karat[] = [24, 22, 21, 18, 14];
  return karats
    .map((k) => {
      const sel = page.karat === k ? ' class="hl"' : '';
      const link = k === 14 ? `<span>عيار ${k}</span>` : `<a href="${SITE_ORIGIN}/ar/saudi/${k}k/">سعر الذهب عيار ${k}</a>`;
      return `<tr${sel}><td><span class="kbadge">${k}K</span> ${link}</td><td class="num" data-gold-karat="${k}" data-gold-unit="gram">${esc(fmtSar(snap.usdPerOz, snap.sarRate, 'gram', k))}</td><td class="num" data-gold-karat="${k}" data-gold-unit="ounce">${esc(fmtSar(snap.usdPerOz, snap.sarRate, 'ounce', k))}</td></tr>`;
    })
    .join('');
}

function karatWeightsHtml(karat: 24 | 22 | 21 | 18, snap: SeoPriceSnapshot): string {
  const rows: { label: string; unit: Unit; mult: number; vat?: boolean }[] = [
    { label: '1 جرام (سعر السوق)', unit: 'gram', mult: 1 },
    { label: '1 جرام (شامل الضريبة 15%)', unit: 'gram', mult: 1, vat: true },
    { label: '5 جرام', unit: 'gram', mult: 5 },
    { label: '10 جرام', unit: 'gram', mult: 10 },
    { label: '50 جرام', unit: 'gram', mult: 50 },
    { label: '100 جرام', unit: 'gram', mult: 100 },
    { label: '1 تولة (11.664 جم)', unit: 'tola', mult: 1 },
    { label: '1 أونصة (31.103 جم)', unit: 'ounce', mult: 1 },
    { label: '1 كيلوجرام (1000 جم)', unit: 'kg', mult: 1 },
  ];
  return rows
    .map(
      (r) =>
        `<tr><td>${r.label}</td><td class="num" data-gold-karat="${karat}" data-gold-unit="${r.unit}" data-gold-mult="${r.mult}"${r.vat ? ' data-gold-vat="1"' : ''}>${esc(fmtSar(snap.usdPerOz, snap.sarRate, r.unit, karat, r.mult, Boolean(r.vat)))}</td></tr>`,
    )
    .join('');
}

export function renderSeoPage(page: SeoPageDef, snap: SeoPriceSnapshot, hydrateScriptPath: string): string {
  validatePriceSnapshot(snap);
  const canonical = `${SITE_ORIGIN}${page.path}`;
  const focusKarat: Karat = page.karat ?? 24;
  const focusPrice = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', focusKarat);
  const price21 = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', 21);
  const oz24 = fmtSar(snap.usdPerOz, snap.sarRate, 'ounce', 24);
  const nisabSar = formatMoney(convert(snap.usdPerOz, snap.sarRate, 'gram', 24) * NISAB_GRAMS, 'SAR', false, 'ar');
  const updatedText = `تحديث ${timeAgo(snap.updatedAtMs, snap.updatedAtMs, 'ar')}`;
  const buildIso = formatUtcIso(snap.updatedAtMs);
  const buildDisplay = formatUtcDisplay(snap.updatedAtMs);
  const richDesc = `${page.description} السعر الحالي عيار ${focusKarat}: ${focusPrice} للجرام.`;

  const karatLinks = SEO_PAGES.filter((p) => p.kind === 'karat')
    .map((p) => `<a class="pill${p.path === page.path ? ' on' : ''}" href="${SITE_ORIGIN}${p.path}">سعر الذهب ${p.navLabel}</a>`)
    .join('');

  const cityLinks = SEO_PAGES.filter((p) => p.kind === 'city')
    .map((p) => `<a class="pill${p.path === page.path ? ' on' : ''}" href="${SITE_ORIGIN}${p.path}">سعر الذهب في ${p.navLabel}</a>`)
    .join('');

  const breadcrumbItems = [
    { '@type': 'ListItem', position: 1, name: 'GoldAlert', item: `${SITE_ORIGIN}/` },
    { '@type': 'ListItem', position: 2, name: 'سعر الذهب في السعودية', item: `${SITE_ORIGIN}/ar/` },
    ...(page.kind !== 'home' ? [{ '@type': 'ListItem', position: 3, name: page.h1, item: canonical }] : []),
  ];

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': canonical,
        url: canonical,
        name: page.title,
        description: richDesc,
        inLanguage: 'ar-SA',
        dateModified: buildIso,
        isPartOf: { '@type': 'WebSite', name: 'GoldAlert', url: `${SITE_ORIGIN}/` },
      },
      { '@type': 'BreadcrumbList', itemListElement: breadcrumbItems },
    ],
  });

  const secondaryCard =
    page.kind === 'karat'
      ? `<section class="card">
        <h2>أسعار الأوزان لذهب عيار ${focusKarat} بالريال السعودي</h2>
        <table><tbody>${karatWeightsHtml(page.karat!, snap)}</tbody></table>
        <p class="note">الأسعار أعلاه تمثل السعر العالمي الفوري بالريال السعودي. تضيف محلات الذهب في السعودية مصنعية حسب القطعة وتُطبّق ضريبة القيمة المضافة 15%.</p>
      </section>`
      : `<section class="card">
        <h2>ملخص السوق ونصاب الزكاة في السعودية</h2>
        <table><tbody>
          <tr><td>عيار 24 للجرام (ذهب خالص)</td><td class="num" data-gold-karat="24" data-gold-unit="gram">${esc(fmtSar(snap.usdPerOz, snap.sarRate, 'gram', 24))}</td></tr>
          <tr><td>عيار 21 للجرام (الأكثر مبيعاً)</td><td class="num" data-gold-karat="21" data-gold-unit="gram">${esc(price21)}</td></tr>
          <tr><td>أونصة الذهب عيار 24 (31.1 جم)</td><td class="num" data-gold-karat="24" data-gold-unit="ounce">${esc(oz24)}</td></tr>
          <tr><td>نصاب زكاة الذهب (85 جم عيار 24)</td><td class="num" data-gold-nisab="1">${esc(nisabSar)}</td></tr>
        </tbody></table>
        <p class="note">تعرض هذه الصفحة لقطة سعرية حقيقية وقت البناء ويتم تحديثها تلقائياً على جهازك مباشرة من مصدر PAXG المعتمد في التطبيق.</p>
      </section>`;

  return `<!doctype html>
<html lang="ar" dir="rtl" data-theme="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${esc(page.title)}</title>
    <meta name="description" content="${esc(richDesc)}" />
    <link rel="canonical" href="${canonical}" />
    <link rel="alternate" hreflang="ar-SA" href="${canonical}" />
    <link rel="alternate" hreflang="ar" href="${canonical}" />
    <link rel="alternate" hreflang="en" href="${SITE_ORIGIN}/" />
    <link rel="alternate" hreflang="x-default" href="${SITE_ORIGIN}/" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="GoldAlert" />
    <meta property="og:locale" content="ar_SA" />
    <meta property="og:locale:alternate" content="en_US" />
    <meta property="og:title" content="${esc(page.title)}" />
    <meta property="og:description" content="${esc(richDesc)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${OG_IMAGE_AR_URL}" />
    <meta property="og:image:width" content="${OG_IMAGE_WIDTH}" />
    <meta property="og:image:height" content="${OG_IMAGE_HEIGHT}" />
    <meta property="og:image:alt" content="${esc(OG_IMAGE_ALT_AR)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(page.title)}" />
    <meta name="twitter:description" content="${esc(richDesc)}" />
    <meta name="twitter:image" content="${OG_IMAGE_AR_URL}" />
    <meta name="theme-color" content="#0b0e11" />
    <link rel="icon" href="/favicon.ico" sizes="48x48" />
    <link rel="icon" href="/logo.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/apple-touch-icon-180x180.png" />
    <style>${CRITICAL_CSS}</style>
    <script type="application/ld+json">${jsonLd}</script>
  </head>
  <body>
    <header class="top">
      <div class="top-in">
        <a class="brand" href="${SITE_ORIGIN}/ar/"><span>Gold<b>Alert</b> السعودية</span></a>
        <a class="nav-cta" href="${SITE_ORIGIN}/">فتح التطبيق التفاعلي ←</a>
      </div>
    </header>
    <main class="wrap">
      <nav class="crumbs" aria-label="مسار التنقل">
        <a href="${SITE_ORIGIN}/">الرئيسية</a><span>/</span>
        <a href="${SITE_ORIGIN}/ar/">أسعار الذهب في السعودية</a>
        ${page.kind !== 'home' ? `<span>/</span><span>${esc(page.navLabel)}</span>` : ''}
      </nav>

      <section class="card hero">
        <div class="hero-top">
          <span>سعر جرام الذهب عيار ${focusKarat} · بالريال السعودي (SAR)</span>
          <span class="live"><i></i>مباشر</span>
        </div>
        <h1>${esc(page.h1)}</h1>
        <div class="price" data-gold-karat="${focusKarat}" data-gold-unit="gram">${esc(focusPrice)}</div>
        <p class="sub">${esc(page.intro)}</p>
        <div class="meta">
          <span data-gold-updated="1">${esc(updatedText)}</span> · المصدر: <b data-gold-source="1">${esc(snap.source)}</b> · <small dir="ltr">Updated: <time data-gold-updated-utc="1" datetime="${buildIso}">${buildDisplay}</time></small>
        </div>
        <div class="btns">
          <a class="btn btn-p" href="${SITE_ORIGIN}/">الأسعار المباشرة والحاسبة</a>
          <a class="btn" href="${SITE_ORIGIN}/chart/">الرسم البياني</a>
          <a class="btn" href="${SITE_ORIGIN}/advice/">توصية الشراء والبيع</a>
          <a class="btn" href="${SITE_ORIGIN}/alerts/">تنبيهات السعر</a>
          <a class="btn" href="${SITE_ORIGIN}/zakat/">حاسبة زكاة الذهب</a>
        </div>
      </section>

      <div class="grid">
        <section class="card">
          <h2>أسعار الذهب اليوم في السعودية حسب العيار</h2>
          <table>
            <thead><tr><th>العيار</th><th class="num">للجرام (SAR)</th><th class="num">للأونصة (SAR)</th></tr></thead>
            <tbody>${karatRowsHtml(page, snap)}</tbody>
          </table>
        </section>
        ${secondaryCard}
      </div>

      <section class="card">
        <h2>تصفح أسعار الذهب حسب العيار والمدينة في السعودية</h2>
        <div class="pills">
          <a class="pill${page.path === '/ar/' ? ' on' : ''}" href="${SITE_ORIGIN}/ar/">سعر الذهب في السعودية</a>
          ${karatLinks}
        </div>
        <div class="pills">${cityLinks}</div>
      </section>
    </main>
    <footer class="foot">© ${new Date(snap.updatedAtMs).getUTCFullYear()} <b>90studio</b> · <a href="${SITE_ORIGIN}/">GoldAlert</a></footer>
    <script type="module" src="${hydrateScriptPath}"></script>
  </body>
</html>`;
}

function renderTopbarShell(activePath: string): string {
  const nav = [
    { href: '/', label: 'Home' },
    { href: '/chart/', label: 'Chart' },
    { href: '/advice/', label: 'Advice' },
    { href: '/alerts/', label: 'Alerts' },
    { href: '/zakat/', label: 'Zakat' },
    { href: '/ar/', label: 'العربية' },
  ];
  return `<header class="topbar">
    <a href="/" class="brand"><span>Gold<b>Alert</b></span></a>
    <nav class="tabs" aria-label="Main navigation">
      ${nav.map((n) => `<a href="${n.href}"${n.href === activePath ? ' class="on" aria-current="page"' : ''}><span>${n.label}</span></a>`).join('')}
    </nav>
  </header>`;
}

export function renderEnglishHomeJsonLd(snap: SeoPriceSnapshot): string {
  validatePriceSnapshot(snap);
  const p24 = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', 24, 1, false, 'en');
  const p21 = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', 21, 1, false, 'en');
  const buildIso = formatUtcIso(snap.updatedAtMs);
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${SITE_ORIGIN}/#website`,
        name: 'GoldAlert',
        url: `${SITE_ORIGIN}/`,
        inLanguage: ['en', 'ar-SA'],
      },
      {
        '@type': 'WebPage',
        '@id': `${SITE_ORIGIN}/`,
        url: `${SITE_ORIGIN}/`,
        name: 'GoldAlert — Live Gold Prices in Saudi Arabia (SAR)',
        description: `Live gold price today in Saudi Arabia in SAR: 24K ${p24}/g and 21K ${p21}/g. Gold Zakat calculator, buy/sell advice, 7-day forecast, and price alerts.`,
        inLanguage: 'en',
        dateModified: buildIso,
        isPartOf: { '@id': `${SITE_ORIGIN}/#website` },
      },
    ],
  });
}

export function renderEnglishHomeInnerHtml(snap: SeoPriceSnapshot): string {
  validatePriceSnapshot(snap);
  const buildIso = formatUtcIso(snap.updatedAtMs);
  const buildDisplay = formatUtcDisplay(snap.updatedAtMs);
  const p24 = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', 24, 1, false, 'en');
  const ozSar = fmtSar(snap.usdPerOz, snap.sarRate, 'ounce', 24, 1, false, 'en');
  const ozUsd = formatMoney(snap.usdPerOz, 'USD', false, 'en');
  const nisabSar = formatMoney(convert(snap.usdPerOz, snap.sarRate, 'gram', 24) * NISAB_GRAMS, 'SAR', false, 'en');

  const karatRows = KARAT_META.map((k) => {
    const gramPrice = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', k.karat, 1, false, 'en');
    const gramVat = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', k.karat, 1, true, 'en');
    return `<tr>
      <td><span class="kbadge">${k.karat}K</span> <span class="muted small">${esc(k.noteEn)}</span></td>
      <td class="num">${esc(gramPrice)}</td>
      <td class="num muted small">${esc(gramVat)}</td>
    </tr>`;
  }).join('');

  return `<div class="app">
    ${renderTopbarShell('/')}
    <main>
      <div class="grid">
        <div class="col">
          <section class="card hero">
            <div class="hero-top">
              <span class="muted">Live 24K Gold Price · Per Gram (SAR)</span>
              <span class="live"><i></i>LIVE</span>
            </div>
            <h1 class="seo-h1">Gold price today in Saudi Arabia, live in SAR</h1>
            <div class="hero-price">${esc(p24)}</div>
            <p class="seo-intro">${esc(ENGLISH_HOME_INTRO)}</p>
            <div class="seo-links">
              <a class="btn btn-primary" href="/zakat/">Gold Zakat Calculator</a>
              <a class="btn" href="/advice/">Buy/Sell Advice</a>
              <a class="btn" href="/alerts/">Price Alerts</a>
              <a class="btn" href="/chart/">Live Chart</a>
              <a class="btn btn-ghost" href="/ar/" hreflang="ar">العربية (أسعار الذهب في السعودية)</a>
            </div>
            <div class="seo-updated">Updated: <time datetime="${buildIso}">${buildDisplay}</time> · Spot: ${esc(ozUsd)}/oz (${esc(snap.source)})</div>
          </section>
        </div>
        <div class="col">
          <section class="card">
            <div class="card-head"><h2>Saudi Gold Prices per Gram in SAR</h2></div>
            <table class="ktable">
              <thead>
                <tr><th>Karat</th><th class="num">Spot / g</th><th class="num">Est. +15% VAT</th></tr>
              </thead>
              <tbody>${karatRows}</tbody>
            </table>
          </section>
          <section class="card">
            <div class="card-head"><h2>Quick Reference &amp; Arabic Guides</h2></div>
            <div class="kv">
              <span>24K Gold Ounce (31.1 g)</span><b>${esc(ozSar)}</b>
              <span>Global Spot (USD / oz)</span><b>${esc(ozUsd)}</b>
              <span>Gold Zakat Nisab (85 g 24K)</span><b>${esc(nisabSar)}</b>
            </div>
            <div class="seo-links">
              <a class="btn btn-sm" href="/ar/">أسعار الذهب في السعودية</a>
              <a class="btn btn-sm" href="/ar/saudi/24k/">عيار 24</a>
              <a class="btn btn-sm" href="/ar/saudi/21k/">عيار 21</a>
              <a class="btn btn-sm" href="/ar/saudi/riyadh/">الرياض</a>
              <a class="btn btn-sm" href="/ar/saudi/jeddah/">جدة</a>
            </div>
          </section>
        </div>
      </div>
      <footer class="footer muted small">© ${new Date(snap.updatedAtMs).getUTCFullYear()} <b>90studio</b> · GoldAlert</footer>
    </main>
  </div>`;
}

export function injectEnglishHomeHtml(builtIndexHtml: string, snap: SeoPriceSnapshot): string {
  validatePriceSnapshot(snap);
  const p24 = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', 24, 1, false, 'en');
  const p21 = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', 21, 1, false, 'en');
  const desc = `Live gold price today in Saudi Arabia: 24K ${p24}/g, 21K ${p21}/g. Gold Zakat calculator (85g nisab), buy/sell advice, 7-day forecast, and price alerts.`;
  const jsonLdTag = `<script type="application/ld+json">${renderEnglishHomeJsonLd(snap)}</script>`;
  const inner = `<!-- PRERENDER_START -->${renderEnglishHomeInnerHtml(snap)}<!-- PRERENDER_END -->`;

  let out = builtIndexHtml.replace(
    /<meta name="description" content="[^"]*"\s*\/>/,
    `<meta name="description" content="${esc(desc)}" />`,
  );

  if (out.includes('<!-- JSON_LD -->')) {
    out = out.replace('<!-- JSON_LD -->', jsonLdTag);
  } else if (/<script type="application\/ld\+json">[\s\S]*?<\/script>/.test(out)) {
    out = out.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, jsonLdTag);
  } else {
    out = out.replace('</head>', `    ${jsonLdTag}\n  </head>`);
  }

  if (/<div id="app"><\/div>/.test(out)) {
    out = out.replace('<div id="app"></div>', `<div id="app">${inner}</div>`);
  } else if (/<!-- PRERENDER_START -->[\s\S]*?<!-- PRERENDER_END -->/.test(out)) {
    out = out.replace(/<!-- PRERENDER_START -->[\s\S]*?<!-- PRERENDER_END -->/, inner);
  } else {
    throw new Error('Could not find <div id="app"></div> in built index.html');
  }
  return out;
}

export function renderAppRoutePage(
  route: AppRoutePageDef,
  snap: SeoPriceSnapshot,
  bundle: AppBundleTags,
): string {
  validatePriceSnapshot(snap);
  const canonical = `${SITE_ORIGIN}${route.path}`;
  const buildIso = formatUtcIso(snap.updatedAtMs);
  const buildDisplay = formatUtcDisplay(snap.updatedAtMs);
  const p24 = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', 24, 1, false, 'en');
  const p22 = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', 22, 1, false, 'en');
  const p21 = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', 21, 1, false, 'en');
  const p18 = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', 18, 1, false, 'en');
  const ozUsd = formatMoney(snap.usdPerOz, 'USD', false, 'en');
  const nisabSar = formatMoney(convert(snap.usdPerOz, snap.sarRate, 'gram', 24) * NISAB_GRAMS, 'SAR', false, 'en');
  const richDesc = `${route.description} Current 24K gold price: ${p24}/g.`;

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': canonical,
        url: canonical,
        name: route.title,
        description: richDesc,
        inLanguage: 'en',
        dateModified: buildIso,
        isPartOf: { '@type': 'WebSite', name: 'GoldAlert', url: `${SITE_ORIGIN}/` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'GoldAlert', item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: route.navLabel, item: canonical },
        ],
      },
    ],
  });

  const extraKv =
    route.slug === 'zakat'
      ? `<span>Live 24K Gold Price (per gram)</span><b>${esc(p24)}</b>
         <span>Nisab Threshold (85 g pure 24K)</span><b>${esc(nisabSar)}</b>
         <span>Zakat Rate</span><b>2.5%</b>
         <span>21K Gold Price (per gram)</span><b>${esc(p21)}</b>`
      : `<span>24K Gold (per gram)</span><b>${esc(p24)}</b>
         <span>22K Gold (per gram)</span><b>${esc(p22)}</b>
         <span>21K Gold (per gram)</span><b>${esc(p21)}</b>
         <span>18K Gold (per gram)</span><b>${esc(p18)}</b>
         <span>Global Spot (USD / oz)</span><b>${esc(ozUsd)}</b>`;

  const bulletsHtml = route.bullets.map((b) => `<li>${esc(b)}</li>`).join('');

  return `<!doctype html>
<html lang="en" data-theme="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${esc(route.title)}</title>
    <meta name="description" content="${esc(richDesc)}" />
    <meta name="theme-color" content="#0b0e11" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="GoldAlert" />
    <link rel="canonical" href="${canonical}" />
    <link rel="alternate" hreflang="en" href="${canonical}" />
    <link rel="alternate" hreflang="ar-SA" href="${SITE_ORIGIN}/ar/" />
    <link rel="alternate" hreflang="ar" href="${SITE_ORIGIN}/ar/" />
    <link rel="alternate" hreflang="x-default" href="${canonical}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="GoldAlert" />
    <meta property="og:locale" content="en_US" />
    <meta property="og:locale:alternate" content="ar_SA" />
    <meta property="og:title" content="${esc(route.title)}" />
    <meta property="og:description" content="${esc(richDesc)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${OG_IMAGE_URL}" />
    <meta property="og:image:width" content="${OG_IMAGE_WIDTH}" />
    <meta property="og:image:height" content="${OG_IMAGE_HEIGHT}" />
    <meta property="og:image:alt" content="${esc(OG_IMAGE_ALT_EN)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(route.title)}" />
    <meta name="twitter:description" content="${esc(richDesc)}" />
    <meta name="twitter:image" content="${OG_IMAGE_URL}" />
    <link rel="icon" href="/favicon.ico" sizes="48x48" />
    <link rel="icon" href="/logo.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/apple-touch-icon-180x180.png" />
    <script type="application/ld+json">${jsonLd}</script>
    <script>
      try {
        var s = JSON.parse(localStorage.getItem('goldalert.settings.v1') || '{}');
        if (s.theme) document.documentElement.dataset.theme = s.theme;
        if (s.lang) {
          document.documentElement.lang = s.lang;
          document.documentElement.dir = s.lang === 'ar' || s.lang === 'ur' ? 'rtl' : 'ltr';
        }
      } catch (e) {}
    </script>
    ${bundle.scriptTag}${bundle.preloadTags?.length ? `\n    ${bundle.preloadTags.join('\n    ')}` : ''}
    ${bundle.styleTag}
    ${bundle.manifestTag}
  </head>
  <body>
    <div id="app">
      <div class="app">
        ${renderTopbarShell(route.path)}
        <main>
          <div class="grid">
            <div class="col">
              <section class="card hero">
                <div class="hero-top">
                  <span class="muted">GoldAlert · ${esc(route.navLabel)}</span>
                  <span class="live"><i></i>LIVE</span>
                </div>
                <h1 class="seo-h1">${esc(route.h1)}</h1>
                <div class="hero-price">${esc(p24)}</div>
                <p class="seo-intro">${esc(route.summary)}</p>
                <ul class="steps small">${bulletsHtml}</ul>
                <div class="seo-links">
                  <a class="btn btn-primary" href="/">Live Home Dashboard</a>
                  <a class="btn" href="/zakat/">Zakat Calculator</a>
                  <a class="btn" href="/advice/">Advice</a>
                  <a class="btn" href="/alerts/">Alerts</a>
                  <a class="btn" href="/chart/">Chart</a>
                  <a class="btn btn-ghost" href="/ar/" hreflang="ar">العربية</a>
                </div>
                <div class="seo-updated">Updated: <time datetime="${buildIso}">${buildDisplay}</time> · Source: ${esc(snap.source)}</div>
              </section>
            </div>
            <div class="col">
              <section class="card">
                <div class="card-head"><h2>Live Saudi Gold Snapshot (SAR)</h2></div>
                <div class="kv">${extraKv}</div>
              </section>
            </div>
          </div>
          <footer class="footer muted small">© ${new Date(snap.updatedAtMs).getUTCFullYear()} <b>90studio</b> · GoldAlert</footer>
        </main>
      </div>
    </div>
    <noscript><p class="noscript-note">Showing the latest hourly price snapshot. Enable JavaScript for live updates and interactive tools.</p></noscript>
  </body>
</html>`;
}

export function render404Page(): string {
  return `<!doctype html>
<html lang="en" data-theme="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>Page Not Found — GoldAlert</title>
    <meta name="robots" content="noindex, follow" />
    <meta name="description" content="The page you requested could not be found on GoldAlert. Browse live Saudi gold prices in SAR, Zakat calculator, advice, and alerts." />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="GoldAlert" />
    <meta property="og:title" content="Page Not Found — GoldAlert" />
    <meta property="og:description" content="Live gold prices in Saudi Arabia (SAR), Zakat calculator, buy/sell advice, and price alerts." />
    <meta property="og:image" content="${OG_IMAGE_URL}" />
    <meta property="og:image:width" content="${OG_IMAGE_WIDTH}" />
    <meta property="og:image:height" content="${OG_IMAGE_HEIGHT}" />
    <meta property="og:image:alt" content="${esc(OG_IMAGE_ALT_EN)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:image" content="${OG_IMAGE_URL}" />
    <meta name="theme-color" content="#0b0e11" />
    <link rel="icon" href="/favicon.ico" sizes="48x48" />
    <link rel="icon" href="/logo.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="/apple-touch-icon-180x180.png" />
    <style>${CRITICAL_CSS}
.box404{max-width:640px;margin:48px auto;text-align:center}
.code404{display:inline-block;font-size:13px;font-weight:800;letter-spacing:1.2px;color:#1e2329;background:var(--gold);padding:4px 12px;border-radius:999px;margin-bottom:10px}
.box404 .btns{justify-content:center}
    </style>
    <script>
      (function () {
        var known = { home: 'home', zakat: 'zakat', advice: 'advice', alerts: 'alerts', chart: 'chart', settings: 'settings' };
        var seg = location.pathname.replace(/^\\/+|\\/+$/g, '').toLowerCase();
        if (Object.prototype.hasOwnProperty.call(known, seg)) {
          location.replace('/#/' + known[seg]);
        }
      })();
    </script>
  </head>
  <body>
    <header class="top">
      <div class="top-in">
        <a class="brand" href="${SITE_ORIGIN}/"><span>Gold<b>Alert</b></span></a>
        <a class="nav-cta" href="${SITE_ORIGIN}/ar/">العربية</a>
      </div>
    </header>
    <main class="wrap">
      <section class="card hero box404">
        <span class="code404">404</span>
        <h1>Page not found</h1>
        <p class="sub">The page you are looking for does not exist or has moved. Choose one of the live GoldAlert pages below:</p>
        <div class="btns">
          <a class="btn btn-p" href="/">Home</a>
          <a class="btn" href="/zakat/">Zakat Calculator</a>
          <a class="btn" href="/advice/">Advice</a>
          <a class="btn" href="/alerts/">Alerts</a>
          <a class="btn" href="/chart/">Chart</a>
          <a class="btn" href="/ar/">العربية (/ar/)</a>
        </div>
      </section>
    </main>
    <footer class="foot">© ${new Date().getUTCFullYear()} <b>90studio</b> · <a href="${SITE_ORIGIN}/">GoldAlert</a></footer>
  </body>
</html>`;
}

export function renderSitemapXml(lastmodIso: string): string {
  const urls = [
    { loc: `${SITE_ORIGIN}/`, priority: '1.0', freq: 'hourly' },
    ...APP_ROUTE_PAGES.map((r) => ({
      loc: `${SITE_ORIGIN}${r.path}`,
      priority: r.priority,
      freq: 'hourly',
    })),
    ...SEO_PAGES.map((p) => ({
      loc: `${SITE_ORIGIN}${p.path}`,
      priority: p.kind === 'home' ? '0.95' : '0.90',
      freq: 'hourly',
    })),
  ];
  const entries = urls
    .map(
      (u) =>
        `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${lastmodIso}</lastmod>\n    <changefreq>${u.freq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

export function renderRobotsTxt(): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`;
}
