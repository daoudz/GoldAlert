/**
 * Verifies the emitted production build in `dist/` is configured for the root custom domain
 * (`https://goldalert.live`, base `/`), contains no legacy sub-path or github.io URLs,
 * and includes all prerendered Arabic SEO pages, sitemap.xml, and robots.txt.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { SEO_PAGES, SITE_ORIGIN } from '../src/lib/seo-pages.ts';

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

const html = readFileSync(join(DIST_DIR, 'index.html'), 'utf8');
assert.match(html, /<link rel="canonical" href="https:\/\/goldalert\.live\/"\s*\/?>/);
assert.match(html, /src="\/assets\/[^"]+\.js"/);
assert.match(html, /href="\/assets\/[^"]+\.css"/);
assert.match(html, /href="\/manifest\.webmanifest"/);
assert.match(html, /href="\/favicon\.ico"/);
assert.equal(/["']\.\/(assets\/|manifest\.webmanifest)/.test(html), false, 'dist/index.html must use root-based / paths, not ./');

const manifest = JSON.parse(readFileSync(join(DIST_DIR, 'manifest.webmanifest'), 'utf8'));
assert.equal(manifest.start_url, '/');
assert.equal(manifest.scope, '/');
assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);
for (const icon of manifest.icons) {
  assert.ok(String(icon.src).startsWith('/'), `Manifest icon must start with /, got ${icon.src}`);
}

// Verify all 10 prerendered Arabic SEO pages
const seenTitles = new Set<string>();
const seenDescriptions = new Set<string>();

for (const page of SEO_PAGES) {
  const filePath = join(DIST_DIR, page.outFile);
  assert.equal(existsSync(filePath), true, `Missing prerendered page: ${page.outFile}`);
  const pageHtml = readFileSync(filePath, 'utf8');
  const canonicalUrl = `${SITE_ORIGIN}${page.path}`;

  assert.match(pageHtml, /<html\b[^>]*lang="ar"[^>]*dir="rtl"/, `${page.outFile}: missing lang="ar" dir="rtl"`);

  const titleMatch = pageHtml.match(/<title>([^<]+)<\/title>/);
  assert.ok(titleMatch && titleMatch[1].trim().length > 0, `${page.outFile}: missing <title>`);
  assert.equal(seenTitles.has(titleMatch[1]), false, `${page.outFile}: duplicate <title>`);
  seenTitles.add(titleMatch[1]);

  const descMatch = pageHtml.match(/<meta name="description" content="([^"]+)"/);
  assert.ok(descMatch && descMatch[1].trim().length > 0, `${page.outFile}: missing meta description`);
  assert.equal(seenDescriptions.has(descMatch[1]), false, `${page.outFile}: duplicate meta description`);
  seenDescriptions.add(descMatch[1]);

  assert.ok(
    pageHtml.includes(`<link rel="canonical" href="${canonicalUrl}" />`),
    `${page.outFile}: missing canonical ${canonicalUrl}`,
  );
  assert.ok(
    pageHtml.includes(`<link rel="alternate" hreflang="ar-SA" href="${canonicalUrl}" />`),
    `${page.outFile}: missing hreflang ar-SA`,
  );
  assert.ok(
    pageHtml.includes(`<link rel="alternate" hreflang="ar" href="${canonicalUrl}" />`),
    `${page.outFile}: missing hreflang ar`,
  );
  assert.ok(
    pageHtml.includes(`<link rel="alternate" hreflang="en" href="${SITE_ORIGIN}/" />`),
    `${page.outFile}: missing hreflang en`,
  );
  assert.ok(
    pageHtml.includes(`<link rel="alternate" hreflang="x-default" href="${SITE_ORIGIN}/" />`),
    `${page.outFile}: missing hreflang x-default`,
  );
  assert.ok(pageHtml.includes(`<meta property="og:url" content="${canonicalUrl}" />`), `${page.outFile}: missing og:url`);
  assert.match(pageHtml, /<meta property="og:image" content="https:\/\/goldalert\.live\/[^"]+"\s*\/>/, `${page.outFile}: missing og:image`);
  assert.match(pageHtml, /[\u0600-\u06FF]/, `${page.outFile}: missing Arabic text`);
  assert.match(pageHtml, /data-gold-karat="[^"]+"[^>]*>\s*[^\d<]*\d[\d.,]*\d/, `${page.outFile}: missing stamped SAR price`);
  assert.match(pageHtml, /<style>[\s\S]+<\/style>/, `${page.outFile}: missing inline critical CSS`);
  assert.match(pageHtml, /<script type="module" src="\/assets\/seo-hydrate-[^"]+\.js"><\/script>/, `${page.outFile}: missing hydrator module script`);
  assert.equal(/<head>[\s\S]*<script\b[^>]*\bsrc=[\s\S]*<\/head>/i.test(pageHtml), false, `${page.outFile}: render-blocking script in <head>`);

  // Internal linking across all SEO pages + main app
  assert.ok(pageHtml.includes(`href="${SITE_ORIGIN}/"`), `${page.outFile}: missing link to main app`);
  for (const target of SEO_PAGES) {
    assert.ok(pageHtml.includes(`href="${SITE_ORIGIN}${target.path}"`), `${page.outFile}: missing internal link to ${target.path}`);
  }
}

// Verify sitemap.xml and robots.txt
const sitemapPath = join(DIST_DIR, 'sitemap.xml');
assert.equal(existsSync(sitemapPath), true, 'Missing dist/sitemap.xml');
const sitemap = readFileSync(sitemapPath, 'utf8');
assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}/</loc>`), 'sitemap.xml missing root URL');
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
  `verify:build passed (${scanned} emitted files checked in dist/; ${SEO_PAGES.length} Arabic SEO pages + sitemap.xml + robots.txt verified).`,
);
