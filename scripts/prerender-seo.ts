/**
 * Build-time prerenderer for GoldAlert (https://goldalert.live):
 *   - English home page (dist/index.html)
 *   - Clean app route pages (/zakat/, /advice/, /alerts/, /chart/)
 *   - 10 Arabic Saudi SEO pages (/ar/, /ar/saudi/*)
 *   - Branded 404.html, sitemap.xml (with UTC build timestamp), and robots.txt
 *
 * Uses the exact same PAXG-USD spot & FX feeds as the live client app.
 * Falls back to the last valid cached price (.prerender-cache/last-price.json) if live fetch fails;
 * if no valid non-zero price is available, fails the build so broken pages are never published.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchFx, fetchSpot } from '../src/lib/data.ts';
import type { Spot } from '../src/lib/types.ts';
import { convert, FALLBACK_RATES } from '../src/lib/units.ts';
import {
  APP_ROUTE_PAGES,
  formatUtcIso,
  injectEnglishHomeHtml,
  render404Page,
  renderAppRoutePage,
  renderRobotsTxt,
  renderSeoPage,
  renderSitemapXml,
  SEO_PAGES,
  validatePriceSnapshot,
} from '../src/lib/seo-pages.ts';
import type { AppBundleTags, SeoPriceSnapshot } from '../src/lib/seo-pages.ts';

const DIST_DIR = resolve(process.cwd(), 'dist');
const ASSETS_DIR = resolve(DIST_DIR, 'assets');
const CACHE_FILE = resolve(process.cwd(), '.prerender-cache', 'last-price.json');
export const MAX_CACHE_AGE_MS = 48 * 60 * 60 * 1000;

function findHydrateScript(): string {
  const files = readdirSync(ASSETS_DIR);
  const match = files.find((f) => /^seo-hydrate-.*\.js$/.test(f));
  if (!match) {
    throw new Error(`Could not find emitted seo-hydrate-*.js in ${ASSETS_DIR}`);
  }
  return `/assets/${match}`;
}

function extractBundleTags(builtIndexHtml: string): AppBundleTags {
  const scriptMatch = builtIndexHtml.match(/<script\s+type="module"[^>]*src="\/assets\/index-[^"]+\.js"[^>]*><\/script>/);
  const preloadMatches = builtIndexHtml.match(/<link\s+rel="modulepreload"[^>]*href="\/assets\/[^"]+\.js"[^>]*>/g) ?? [];
  const styleMatch = builtIndexHtml.match(/<link\s+rel="stylesheet"[^>]*href="\/assets\/index-[^"]+\.css"[^>]*>/);
  const manifestMatch = builtIndexHtml.match(/<link\s+rel="manifest"[^>]*href="\/manifest\.webmanifest"[^>]*>/);

  if (!scriptMatch) {
    throw new Error('Could not find main module script tag in dist/index.html');
  }
  if (!styleMatch) {
    throw new Error('Could not find main stylesheet link tag in dist/index.html');
  }
  return {
    scriptTag: scriptMatch[0],
    preloadTags: preloadMatches,
    styleTag: styleMatch[0],
    manifestTag: manifestMatch ? manifestMatch[0] : '<link rel="manifest" href="/manifest.webmanifest">',
  };
}

function loadCachedSnapshot(cacheFile: string, nowMs: number, maxCacheAgeMs: number): SeoPriceSnapshot | null {
  if (!existsSync(cacheFile)) return null;
  try {
    const parsed = JSON.parse(readFileSync(cacheFile, 'utf8')) as SeoPriceSnapshot;
    validatePriceSnapshot(parsed);
    if (nowMs - parsed.updatedAtMs > maxCacheAgeMs) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function saveCachedSnapshot(cacheFile: string, snap: SeoPriceSnapshot): void {
  mkdirSync(dirname(cacheFile), { recursive: true });
  writeFileSync(cacheFile, `${JSON.stringify(snap, null, 2)}\n`, 'utf8');
}

export interface ResolveSnapshotOptions {
  fetchSpotFn?: (preferredSource?: string) => Promise<Spot>;
  fetchFxFn?: () => Promise<{ rates: Record<string, number>; source: string }>;
  cacheFile?: string;
  nowMs?: number;
  maxCacheAgeMs?: number;
}

export async function resolveSnapshot(
  options: ResolveSnapshotOptions = {},
): Promise<{ snapshot: SeoPriceSnapshot; fromCache: boolean }> {
  const fetchSpotFn = options.fetchSpotFn ?? fetchSpot;
  const fetchFxFn = options.fetchFxFn ?? fetchFx;
  const cacheFile = options.cacheFile ?? CACHE_FILE;
  const nowMs = options.nowMs ?? Date.now();
  const maxCacheAgeMs = options.maxCacheAgeMs ?? MAX_CACHE_AGE_MS;

  try {
    const [spot, fx] = await Promise.all([
      fetchSpotFn('Coinbase (PAXG)'),
      fetchFxFn().catch(() => ({ rates: FALLBACK_RATES, source: 'fallback' })),
    ]);
    const rawSar = fx.rates?.SAR;
    const sarRate = Number.isFinite(rawSar) && rawSar > 0 && rawSar < 100 ? rawSar : FALLBACK_RATES.SAR;
    const snapshot: SeoPriceSnapshot = {
      usdPerOz: spot.price,
      sarRate,
      updatedAtMs: spot.time,
      source: spot.source,
    };
    validatePriceSnapshot(snapshot);
    saveCachedSnapshot(cacheFile, snapshot);
    return { snapshot, fromCache: false };
  } catch (err) {
    const cached = loadCachedSnapshot(cacheFile, nowMs, maxCacheAgeMs);
    if (cached) {
      console.warn(
        `Live price fetch failed (${(err as Error).message}); falling back to last known price $${cached.usdPerOz.toFixed(2)}/oz from ${formatUtcIso(cached.updatedAtMs)}.`,
      );
      return { snapshot: cached, fromCache: true };
    }
    throw new Error(`Live price fetch failed and no valid cached fallback price exists: ${(err as Error).message}`);
  }
}

function updateSwIndexRevision(indexHtml: string): void {
  const swPath = resolve(DIST_DIR, 'sw.js');
  if (!existsSync(swPath)) return;
  const swContent = readFileSync(swPath, 'utf8');
  const hash = createHash('md5').update(indexHtml, 'utf8').digest('hex');
  const pattern = /\{"revision":"[a-f0-9]+","url":"index\.html"\}/;
  if (swContent.includes('"url":"index.html"') && !pattern.test(swContent)) {
    throw new Error('Could not locate index.html precache revision entry in dist/sw.js');
  }
  const updated = swContent.replace(pattern, `{"revision":"${hash}","url":"index.html"}`);
  if (updated !== swContent) {
    writeFileSync(swPath, updated, 'utf8');
  }
}

async function main() {
  const hydrateScriptPath = findHydrateScript();
  const builtIndexPath = resolve(DIST_DIR, 'index.html');
  const builtIndexHtml = readFileSync(builtIndexPath, 'utf8');
  const bundleTags = extractBundleTags(builtIndexHtml);

  const { snapshot, fromCache } = await resolveSnapshot();
  validatePriceSnapshot(snapshot);

  // 1. Prerender English home page (dist/index.html) and sync SW precache revision
  const homeHtml = injectEnglishHomeHtml(builtIndexHtml, snapshot);
  writeFileSync(builtIndexPath, homeHtml, 'utf8');
  updateSwIndexRevision(homeHtml);

  // 2. Prerender clean app route pages (/zakat/, /advice/, /alerts/, /chart/)
  for (const route of APP_ROUTE_PAGES) {
    const outPath = resolve(DIST_DIR, route.outFile);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, renderAppRoutePage(route, snapshot, bundleTags), 'utf8');
  }

  // 3. Prerender 10 Arabic Saudi SEO pages (/ar/, /ar/saudi/*)
  for (const page of SEO_PAGES) {
    const outPath = resolve(DIST_DIR, page.outFile);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, renderSeoPage(page, snapshot, hydrateScriptPath), 'utf8');
  }

  // 4. Write custom branded 404.html
  writeFileSync(resolve(DIST_DIR, '404.html'), render404Page(), 'utf8');

  // 5. Write sitemap.xml (full UTC ISO timestamp) and robots.txt
  const lastmod = formatUtcIso(snapshot.updatedAtMs);
  writeFileSync(resolve(DIST_DIR, 'sitemap.xml'), renderSitemapXml(lastmod), 'utf8');
  writeFileSync(resolve(DIST_DIR, 'robots.txt'), renderRobotsTxt(), 'utf8');

  const sar24 = convert(snapshot.usdPerOz, snapshot.sarRate, 'gram', 24).toFixed(2);
  console.log(
    `Prerendered English home + ${APP_ROUTE_PAGES.length} clean app routes + ${SEO_PAGES.length} Arabic SEO pages + 404.html + sitemap.xml + robots.txt ` +
      `(spot $${snapshot.usdPerOz.toFixed(2)}/oz via ${snapshot.source}${fromCache ? ' [cached fallback]' : ''}, 24K = SAR ${sar24}/g, lastmod ${lastmod}).`,
  );
}

const isEntryPoint =
  typeof process.argv[1] === 'string' && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
