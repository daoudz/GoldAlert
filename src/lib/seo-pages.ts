/**
 * Build-time prerendered Arabic SEO landing pages for Saudi gold-price searches.
 * Pure TypeScript (no DOM or npm imports) so Node and Vite tests can share it.
 */
import type { Karat, Unit } from './types.ts';
import { convert, SHOP_VAT_RATE } from './units.ts';
import { formatMoney, timeAgo } from './format.ts';

export const SITE_ORIGIN = 'https://goldalert.live';
export const OG_IMAGE_URL = `${SITE_ORIGIN}/pwa-512x512.png`;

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

export interface SeoPriceSnapshot {
  usdPerOz: number;
  sarRate: number;
  updatedAtMs: number;
  source: string;
}

const KARAT_META: { karat: 24 | 22 | 21 | 18; slug: string; noteAr: string }[] = [
  { karat: 24, slug: '24k', noteAr: 'ذهب خالص عيار 24 (نقاء 99.9%) للسبائك والعملات الذهبية والادخار.' },
  { karat: 22, slug: '22k', noteAr: 'ذهب عيار 22 (نقاء 91.6%) الشائع في العملات والمجوهرات الخليجية.' },
  { karat: 21, slug: '21k', noteAr: 'ذهب عيار 21 (نقاء 87.5%) العيار الأكثر تداولاً في أسواق الذهب السعودية.' },
  { karat: 18, slug: '18k', noteAr: 'ذهب عيار 18 (نقاء 75.0%) المفضل للمجوهرات العصرية والأحجار الكريمة.' },
];

const CITIES: { slug: string; nameAr: string; marketNote: string }[] = [
  {
    slug: 'riyadh',
    nameAr: 'الرياض',
    marketNote: 'تُحدّث أسعار الذهب في الرياض (سوق الثميري وطيبة والعليا) لحظياً استناداً إلى السعر العالمي للأونصة بالريال السعودي، مع إضافة المصنعية وضريبة القيمة المضافة 15% عند الشراء من المحلات.',
  },
  {
    slug: 'jeddah',
    nameAr: 'جدة',
    marketNote: 'يعرض هذا الدليل سعر جرام الذهب المباشر في جدة (سوق اليمامة والبلد والكندرة) بالريال السعودي لجميع الأعيرة 24 و22 و21 و18 قبل المصنعية والضريبة.',
  },
  {
    slug: 'dammam',
    nameAr: 'الدمام',
    marketNote: 'تابع سعر الذهب اليوم في الدمام والمنطقة الشرقية بالريال السعودي لحظة بلحظة، وقارن السعر العالمي الفوري مع التكلفة التقديرية شاملة الضريبة 15%.',
  },
  {
    slug: 'makkah',
    nameAr: 'مكة المكرمة',
    marketNote: 'أسعار الذهب اليوم في مكة المكرمة بالريال السعودي لجميع الأعيرة للزوار والمقيمين، محدثة تلقائياً من السعر العالمي المباشر دون مصنعية.',
  },
  {
    slug: 'madinah',
    nameAr: 'المدينة المنورة',
    marketNote: 'تعرّف على سعر جرام الذهب اليوم في المدينة المنورة بالريال السعودي لعيار 24 و22 و21 و18 مع حاسبة الزكاة وتنبيهات الأسعار المجانية.',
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
    description: 'تابع سعر الذهب اليوم في السعودية بالريال السعودي لحظة بلحظة لعيار 24 و22 و21 و18، مع السعر المباشر للأونصة وحاسبة الزكاة وتنبيهات الأسعار.',
    intro: 'سعر جرام الذهب المباشر في المملكة العربية السعودية بالريال السعودي لجميع الأعيرة، يتم تحديثه تلقائياً من نفس مصدر السعر العالمي المعتمد في تطبيق GoldAlert.',
  },
  ...KARAT_META.map((k): SeoPageDef => ({
    path: `/ar/saudi/${k.slug}/`,
    outFile: `ar/saudi/${k.slug}/index.html`,
    kind: 'karat',
    karat: k.karat,
    navLabel: `عيار ${k.karat}`,
    title: `سعر الذهب عيار ${k.karat} اليوم في السعودية بالريال | GoldAlert`,
    h1: `سعر الذهب عيار ${k.karat} اليوم في السعودية`,
    description: `سعر جرام الذهب عيار ${k.karat} اليوم في السعودية بالريال السعودي مع جدول الأوزان (1 جم، 10 جم، 50 جم، أونصة، تولة) والسعر التقديري شامل الضريبة 15%.`,
    intro: k.noteAr,
  })),
  ...CITIES.map((c): SeoPageDef => ({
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
  })),
];

function esc(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtSar(usdPerOz: number, sarRate: number, unit: Unit, karat: Karat, mult = 1, vat = false): string {
  const base = convert(usdPerOz, sarRate, unit, karat) * mult;
  const val = vat ? base * (1 + SHOP_VAT_RATE) : base;
  return formatMoney(val, 'SAR', false, 'ar');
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
  const canonical = `${SITE_ORIGIN}${page.path}`;
  const focusKarat: Karat = page.karat ?? 24;
  const focusPrice = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', focusKarat);
  const price21 = fmtSar(snap.usdPerOz, snap.sarRate, 'gram', 21);
  const oz24 = fmtSar(snap.usdPerOz, snap.sarRate, 'ounce', 24);
  const nisabSar = formatMoney(convert(snap.usdPerOz, snap.sarRate, 'gram', 24) * 85, 'SAR', false, 'ar');
  const updatedText = `تحديث ${timeAgo(snap.updatedAtMs, snap.updatedAtMs, 'ar')} · ${snap.source}`;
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
    <meta property="og:image" content="${OG_IMAGE_URL}" />
    <meta property="og:image:width" content="512" />
    <meta property="og:image:height" content="512" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content="${esc(page.title)}" />
    <meta name="twitter:description" content="${esc(richDesc)}" />
    <meta name="twitter:image" content="${OG_IMAGE_URL}" />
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
          <span data-gold-updated="1">${esc(updatedText)}</span> · المصدر: <b data-gold-source="1">${esc(snap.source)}</b>
        </div>
        <div class="btns">
          <a class="btn btn-p" href="${SITE_ORIGIN}/">الأسعار المباشرة والحاسبة</a>
          <a class="btn" href="${SITE_ORIGIN}/#/chart">الرسم البياني</a>
          <a class="btn" href="${SITE_ORIGIN}/#/advice">توصية الشراء والبيع</a>
          <a class="btn" href="${SITE_ORIGIN}/#/alerts">تنبيهات السعر</a>
          <a class="btn" href="${SITE_ORIGIN}/#/zakat">حاسبة زكاة الذهب</a>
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

export function renderSitemapXml(lastmodIso: string): string {
  const urls = [
    { loc: `${SITE_ORIGIN}/`, priority: '1.0', freq: 'hourly' },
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
