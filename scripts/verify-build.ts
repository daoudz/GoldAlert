/**
 * Verifies the emitted production build in `dist/` is configured for the root custom domain
 * (`https://goldalert.live`, base `/`), contains no legacy sub-path or github.io URLs,
 * and includes prerendered English home, clean app route pages, Arabic SEO pages,
 * custom 404.html, 1200x630 OG images, sitemap.xml, and robots.txt.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import assert from 'node:assert/strict';
import {
  APP_ROUTE_PAGES,
  OG_IMAGE_AR_URL,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_URL,
  OG_IMAGE_WIDTH,
  SEO_PAGES,
  SITE_ORIGIN,
} from '../src/lib/seo-pages.ts';

const DIST_DIR = resolve(process.cwd(), 'dist');
const TEXT_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.webmanifest', '.json', '.svg', '.txt', '.xml']);
const FORBIDDEN = /github\.io|\/GoldAlert\//i;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

function assertSingleH1(html: string, label: string) {
  const h1Matches = html.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi) ?? [];
  assert.equal(h1Matches.length, 1, `${label}: expected exactly 1 <h1>, found ${h1Matches.length}`);
}

function assertSingleCanonical(html: string, expectedUrl: string, label: string) {
  const canonicals = html.match(/<link\s+rel="canonical"\s+href="[^"]+"\s*\/?>/gi) ?? [];
  assert.equal(canonicals.length, 1, `${label}: expected exactly 1 canonical link, found ${canonicals.length}`);
  assert.ok(
    canonicals[0].includes(`href="${expectedUrl}"`),
    `${label}: canonical must be ${expectedUrl}, got ${canonicals[0]}`,
  );
}

function assertValidJsonLd(html: string, label: string) {
  const matches = [...html.matchAll(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
  assert.ok(matches.length >= 1, `${label}: missing JSON-LD script`);
  let foundDateModified = false;
  for (const m of matches) {
    const parsed = JSON.parse(m[1]);
    assert.equal(parsed['@context'], 'https://schema.org', `${label}: invalid JSON-LD @context`);
    const nodes = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
    for (const n of nodes) {
      if (typeof n.dateModified === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(n.dateModified)) {
        foundDateModified = true;
      }
    }
  }
  assert.equal(foundDateModified, true, `${label}: JSON-LD missing UTC ISO dateModified`);
}

function assertOgAndTwitter(html: string, expectedImageUrl: string, label: string) {
  assert.ok(
    html.includes(`<meta property="og:image" content="${expectedImageUrl}" />`),
    `${label}: missing og:image ${expectedImageUrl}`,
  );
  assert.ok(
    html.includes(`<meta property="og:image:width" content="${OG_IMAGE_WIDTH}" />`),
    `${label}: missing og:image:width ${OG_IMAGE_WIDTH}`,
  );
  assert.ok(
    html.includes(`<meta property="og:image:height" content="${OG_IMAGE_HEIGHT}" />`),
    `${label}: missing og:image:height ${OG_IMAGE_HEIGHT}`,
  );
  assert.match(html, /<meta property="og:image:alt" content="[^"]+"\s*\/>/, `${label}: missing og:image:alt`);
  assert.ok(
    html.includes('<meta name="twitter:card" content="summary_large_image" />'),
    `${label}: twitter:card must be summary_large_image`,
  );
  assert.ok(
    html.includes(`<meta name="twitter:image" content="${expectedImageUrl}" />`),
    `${label}: missing twitter:image ${expectedImageUrl}`,
  );
  assert.equal(html.includes('pwa-512x512.png'), false, `${label}: must not reference 512px icon in HTML`);
}

function assertNonZeroSarPrice(html: string, label: string) {
  // Match SAR price like "SAR 452.12", "SAR\u00a0452.12", or Arabic "452.12 ر.س." / "٤٥٢٫١٢"
  const priceMatch = html.match(/(?:SAR[\s\u00a0]*\d[\d,]*\.\d{2}|\d[\d,]*\.\d{2}[\s\u00a0]*(?:SAR|ر\.س)|[\u0660-\u0669]+[\u066B.][\u0660-\u0669]{2})/);
  assert.ok(priceMatch, `${label}: missing stamped SAR price`);
  assert.equal(/(?:SAR[\s\u00a0]*0\.00\b|>0\.00\s*ر\.س)/i.test(html), false, `${label}: found zero SAR price`);
}

function assertPngDimensionsAndSize(fileName: string) {
  const p = join(DIST_DIR, fileName);
  assert.equal(existsSync(p), true, `Missing dist/${fileName}`);
  const buf = readFileSync(p);
  assert.ok(buf.length > 1000 && buf.length < 300 * 1024, `${fileName}: size ${buf.length} bytes must be < 300 KB`);
  // PNG signature + IHDR width/height at offsets 16..24
  assert.equal(buf.toString('hex', 0, 8), '89504e470d0a1a0a', `${fileName}: invalid PNG header`);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  assert.equal(width, OG_IMAGE_WIDTH, `${fileName}: width ${width} != ${OG_IMAGE_WIDTH}`);
  assert.equal(height, OG_IMAGE_HEIGHT, `${fileName}: height ${height} != ${OG_IMAGE_HEIGHT}`);
}

const files = walk(DIST_DIR);
assert.ok(files.length > 0, 'dist/ is empty — run npm run build first');

const matches: string[] = [];
let scanned = 0;

for (const file of files) {
  if (!TEXT_EXTS.has(extname(file).toLowerCase())) continue;
  scanned++;
  const content = readFileSync(file, 'utf8');
  const m = content.match(FORBIDDEN);
  if (m) {
    matches.push(`${relative(DIST_DIR, file)}: matched "${m[0]}"`);
  }
}

assert.equal(matches.length, 0, `Forbidden legacy host/path found in dist/:\n${matches.join('\n')}`);

// Verify OG share images
assertPngDimensionsAndSize('og-image.png');
assertPngDimensionsAndSize('og-image-ar.png');

// Verify manifest keeps 512px icon
const manifest = JSON.parse(readFileSync(join(DIST_DIR, 'manifest.webmanifest'), 'utf8'));
assert.equal(manifest.start_url, '/');
assert.equal(manifest.scope, '/');
assert.ok(Array.isArray(manifest.icons) && manifest.icons.some((i: any) => i.src === '/pwa-512x512.png'));
for (const icon of manifest.icons) {
  assert.ok(String(icon.src).startsWith('/'), `Manifest icon must start with /, got ${icon.src}`);
}

const seenTitles = new Set<string>();
const seenDescriptions = new Set<string>();

function recordUniqueTitleDesc(html: string, label: string) {
  const titleMatch = html.match(/<title>([^<]+)<\/title>/);
  assert.ok(titleMatch && titleMatch[1].trim().length > 0, `${label}: missing <title>`);
  assert.equal(seenTitles.has(titleMatch[1]), false, `${label}: duplicate <title> "${titleMatch[1]}"`);
  seenTitles.add(titleMatch[1]);

  const descMatch = html.match(/<meta name="description" content="([^"]+)"/);
  assert.ok(descMatch && descMatch[1].trim().length > 0, `${label}: missing meta description`);
  assert.equal(seenDescriptions.has(descMatch[1]), false, `${label}: duplicate meta description`);
  seenDescriptions.add(descMatch[1]);
}

// 1. Verify prerendered English home page (dist/index.html)
const homeHtml = readFileSync(join(DIST_DIR, 'index.html'), 'utf8');
assert.match(homeHtml, /<html\b[^>]*lang="en"/);
recordUniqueTitleDesc(homeHtml, 'index.html');
assertSingleH1(homeHtml, 'index.html');
assertSingleCanonical(homeHtml, `${SITE_ORIGIN}/`, 'index.html');
assert.ok(homeHtml.includes(`<link rel="alternate" hreflang="en" href="${SITE_ORIGIN}/" />`), 'index.html: missing hreflang en');
assert.ok(homeHtml.includes(`<link rel="alternate" hreflang="ar-SA" href="${SITE_ORIGIN}/ar/" />`), 'index.html: missing hreflang ar-SA');
assert.ok(homeHtml.includes(`<link rel="alternate" hreflang="ar" href="${SITE_ORIGIN}/ar/" />`), 'index.html: missing hreflang ar');
assert.ok(homeHtml.includes(`<link rel="alternate" hreflang="x-default" href="${SITE_ORIGIN}/" />`), 'index.html: missing hreflang x-default');
assertOgAndTwitter(homeHtml, OG_IMAGE_URL, 'index.html');
assertValidJsonLd(homeHtml, 'index.html');
assertNonZeroSarPrice(homeHtml, 'index.html');
assert.match(homeHtml, /Updated:\s*<time datetime="\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z">\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC<\/time>/);
assert.equal(/needs JavaScript/i.test(homeHtml), false, 'index.html: must not contain "needs JavaScript" notice');
assert.match(homeHtml, /<noscript>[\s\S]+<\/noscript>/);
assert.ok(homeHtml.includes('24K') && homeHtml.includes('22K') && homeHtml.includes('21K') && homeHtml.includes('18K'));
assert.ok(homeHtml.includes('href="/zakat/"'), 'index.html: missing link to /zakat/');
assert.ok(homeHtml.includes('href="/advice/"'), 'index.html: missing link to /advice/');
assert.ok(homeHtml.includes('href="/alerts/"'), 'index.html: missing link to /alerts/');
assert.ok(homeHtml.includes('href="/ar/"'), 'index.html: missing link to /ar/');
assert.match(homeHtml, /src="\/assets\/[^"]+\.js"/);
assert.match(homeHtml, /href="\/assets\/[^"]+\.css"/);
assert.match(homeHtml, /href="\/manifest\.webmanifest"/);
assert.match(homeHtml, /href="\/favicon\.ico"/);
assert.equal(/["']\.\/(assets\/|manifest\.webmanifest)/.test(homeHtml), false, 'dist/index.html must use root-based / paths, not ./');
assert.equal(/SAR[\s\u00a0][\d,.]+\/g[^"]*in SAR/i.test(homeHtml), false, 'index.html: redundant "SAR ... in SAR" phrasing');

// Verify dist/sw.js excludes og-image*.png and matches final dist/index.html MD5 revision
const swPath = join(DIST_DIR, 'sw.js');
assert.equal(existsSync(swPath), true, 'Missing dist/sw.js');
const swJs = readFileSync(swPath, 'utf8');
assert.equal(swJs.includes('og-image.png'), false, 'dist/sw.js must not precache og-image.png');
assert.equal(swJs.includes('og-image-ar.png'), false, 'dist/sw.js must not precache og-image-ar.png');
const indexMd5 = createHash('md5').update(homeHtml, 'utf8').digest('hex');
assert.ok(
  swJs.includes(`{"revision":"${indexMd5}","url":"index.html"}`),
  `dist/sw.js index.html revision does not match final dist/index.html MD5 (${indexMd5})`,
);

const homePreloadTags = homeHtml.match(/<link\s+rel="modulepreload"[^>]*href="\/assets\/[^"]+\.js"[^>]*>/g) ?? [];

// 2. Verify clean app route pages (/zakat/, /advice/, /alerts/, /chart/)
for (const route of APP_ROUTE_PAGES) {
  const filePath = join(DIST_DIR, route.outFile);
  assert.equal(existsSync(filePath), true, `Missing clean route page: ${route.outFile}`);
  const pageHtml = readFileSync(filePath, 'utf8');
  const canonicalUrl = `${SITE_ORIGIN}${route.path}`;

  assert.match(pageHtml, /<html\b[^>]*lang="en"/, `${route.outFile}: missing lang="en"`);
  recordUniqueTitleDesc(pageHtml, route.outFile);
  assertSingleH1(pageHtml, route.outFile);
  assertSingleCanonical(pageHtml, canonicalUrl, route.outFile);
  assert.ok(pageHtml.includes(`<link rel="alternate" hreflang="en" href="${canonicalUrl}" />`), `${route.outFile}: missing hreflang en`);
  assert.ok(pageHtml.includes(`<link rel="alternate" hreflang="ar-SA" href="${SITE_ORIGIN}/ar/" />`), `${route.outFile}: missing hreflang ar-SA`);
  assert.ok(pageHtml.includes(`<link rel="alternate" hreflang="ar" href="${SITE_ORIGIN}/ar/" />`), `${route.outFile}: missing hreflang ar`);
  assert.ok(pageHtml.includes(`<link rel="alternate" hreflang="x-default" href="${canonicalUrl}" />`), `${route.outFile}: missing hreflang x-default`);
  assert.ok(pageHtml.includes(`<meta property="og:url" content="${canonicalUrl}" />`), `${route.outFile}: missing og:url`);
  assertOgAndTwitter(pageHtml, OG_IMAGE_URL, route.outFile);
  assertValidJsonLd(pageHtml, route.outFile);
  assertNonZeroSarPrice(pageHtml, route.outFile);
  assert.match(pageHtml, /Updated:\s*<time datetime="\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z">\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC<\/time>/);
  assert.match(pageHtml, /src="\/assets\/index-[^"]+\.js"/, `${route.outFile}: missing main app bundle`);
  assert.match(pageHtml, /href="\/assets\/index-[^"]+\.css"/, `${route.outFile}: missing main app stylesheet`);
  assert.equal(/SAR[\s\u00a0][\d,.]+\/g[^"]*in SAR/i.test(pageHtml), false, `${route.outFile}: redundant "SAR ... in SAR" phrasing`);
  for (const preload of homePreloadTags) {
    assert.ok(pageHtml.includes(preload), `${route.outFile}: missing modulepreload tag ${preload}`);
  }
}

// 3. Verify all 10 prerendered Arabic SEO pages
for (const page of SEO_PAGES) {
  const filePath = join(DIST_DIR, page.outFile);
  assert.equal(existsSync(filePath), true, `Missing prerendered page: ${page.outFile}`);
  const pageHtml = readFileSync(filePath, 'utf8');
  const canonicalUrl = `${SITE_ORIGIN}${page.path}`;

  assert.match(pageHtml, /<html\b[^>]*lang="ar"[^>]*dir="rtl"/, `${page.outFile}: missing lang="ar" dir="rtl"`);
  recordUniqueTitleDesc(pageHtml, page.outFile);
  assertSingleH1(pageHtml, page.outFile);
  assertSingleCanonical(pageHtml, canonicalUrl, page.outFile);

  assert.ok(pageHtml.includes(`<link rel="alternate" hreflang="ar-SA" href="${canonicalUrl}" />`), `${page.outFile}: missing hreflang ar-SA`);
  assert.ok(pageHtml.includes(`<link rel="alternate" hreflang="ar" href="${canonicalUrl}" />`), `${page.outFile}: missing hreflang ar`);
  assert.ok(pageHtml.includes(`<link rel="alternate" hreflang="en" href="${SITE_ORIGIN}/" />`), `${page.outFile}: missing hreflang en`);
  assert.ok(pageHtml.includes(`<link rel="alternate" hreflang="x-default" href="${SITE_ORIGIN}/" />`), `${page.outFile}: missing hreflang x-default`);
  assert.ok(pageHtml.includes(`<meta property="og:url" content="${canonicalUrl}" />`), `${page.outFile}: missing og:url`);
  assertOgAndTwitter(pageHtml, OG_IMAGE_AR_URL, page.outFile);
  assertValidJsonLd(pageHtml, page.outFile);
  assert.match(pageHtml, /[\u0600-\u06FF]/, `${page.outFile}: missing Arabic text`);
  assert.match(pageHtml, /data-gold-karat="[^"]+"[^>]*>\s*[^\d<]*\d[\d.,]*\d/, `${page.outFile}: missing stamped SAR price`);
  assertNonZeroSarPrice(pageHtml, page.outFile);
  assert.match(
    pageHtml,
    /Updated:\s*<time data-gold-updated-utc="1" datetime="\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z">\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC<\/time>/,
  );
  assert.match(pageHtml, /<style>[\s\S]+<\/style>/, `${page.outFile}: missing inline critical CSS`);
  assert.match(pageHtml, /<script type="module" src="\/assets\/seo-hydrate-[^"]+\.js"><\/script>/, `${page.outFile}: missing hydrator module script`);
  assert.equal(/<head>[\s\S]*<script\b[^>]*\bsrc=[\s\S]*<\/head>/i.test(pageHtml), false, `${page.outFile}: render-blocking script in <head>`);

  // Clean internal links (no #/ links in prerendered Arabic pages)
  assert.ok(pageHtml.includes(`href="${SITE_ORIGIN}/"`), `${page.outFile}: missing link to main app`);
  assert.ok(pageHtml.includes(`href="${SITE_ORIGIN}/zakat/"`), `${page.outFile}: missing clean /zakat/ link`);
  assert.ok(pageHtml.includes(`href="${SITE_ORIGIN}/advice/"`), `${page.outFile}: missing clean /advice/ link`);
  assert.ok(pageHtml.includes(`href="${SITE_ORIGIN}/alerts/"`), `${page.outFile}: missing clean /alerts/ link`);
  assert.ok(pageHtml.includes(`href="${SITE_ORIGIN}/chart/"`), `${page.outFile}: missing clean /chart/ link`);
  assert.equal(pageHtml.includes('/#/'), false, `${page.outFile}: prerendered page should use clean URLs instead of /#/`);
  for (const target of SEO_PAGES) {
    assert.ok(pageHtml.includes(`href="${SITE_ORIGIN}${target.path}"`), `${page.outFile}: missing internal link to ${target.path}`);
  }
}

// 4. Verify custom 404.html
const notFoundPath = join(DIST_DIR, '404.html');
assert.equal(existsSync(notFoundPath), true, 'Missing dist/404.html');
const notFoundHtml = readFileSync(notFoundPath, 'utf8');
assertSingleH1(notFoundHtml, '404.html');
assert.match(notFoundHtml, /<meta name="robots" content="noindex[^"]*"\s*\/>/i, '404.html: missing noindex');
assert.ok(notFoundHtml.includes('href="/"'), '404.html: missing Home link');
assert.ok(notFoundHtml.includes('href="/zakat/"'), '404.html: missing Zakat link');
assert.ok(notFoundHtml.includes('href="/advice/"'), '404.html: missing Advice link');
assert.ok(notFoundHtml.includes('href="/alerts/"'), '404.html: missing Alerts link');
assert.ok(notFoundHtml.includes('href="/ar/"'), '404.html: missing /ar/ link');
assert.match(notFoundHtml, /location\.replace\('\/#\/'/, '404.html: missing known-route hash forwarder');

// 5. Verify sitemap.xml and robots.txt
const sitemapPath = join(DIST_DIR, 'sitemap.xml');
assert.equal(existsSync(sitemapPath), true, 'Missing dist/sitemap.xml');
const sitemap = readFileSync(sitemapPath, 'utf8');
assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}/</loc>`), 'sitemap.xml missing root URL');
assert.equal(sitemap.includes('404.html'), false, 'sitemap.xml must not include 404.html');
assert.match(sitemap, /<lastmod>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z<\/lastmod>/, 'sitemap.xml missing UTC ISO lastmod');
for (const route of APP_ROUTE_PAGES) {
  assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}${route.path}</loc>`), `sitemap.xml missing ${route.path}`);
}
for (const page of SEO_PAGES) {
  assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}${page.path}</loc>`), `sitemap.xml missing ${page.path}`);
}

const robotsPath = join(DIST_DIR, 'robots.txt');
assert.equal(existsSync(robotsPath), true, 'Missing dist/robots.txt');
const robots = readFileSync(robotsPath, 'utf8');
assert.match(robots, /User-agent:\s*\*/);
assert.match(robots, /Allow:\s*\//);
assert.ok(robots.includes(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`), 'robots.txt missing Sitemap directive');

console.log(
  `verify:build passed (${scanned} emitted files checked in dist/; English home + ${APP_ROUTE_PAGES.length} clean app routes + ${SEO_PAGES.length} Arabic SEO pages + 404.html + OG images + sitemap.xml + robots.txt verified).`,
);
