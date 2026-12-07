/**
 * Build-time prerenderer for Arabic Saudi gold-price SEO pages, sitemap.xml, and robots.txt.
 * Uses the exact same Coinbase/Kraken PAXG-USD spot & FX feeds as the live client app.
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fetchFx, fetchSpot } from '../src/lib/data.ts';
import { convert, FALLBACK_RATES } from '../src/lib/units.ts';
import { renderRobotsTxt, renderSeoPage, renderSitemapXml, SEO_PAGES } from '../src/lib/seo-pages.ts';

const DIST_DIR = resolve(process.cwd(), 'dist');
const ASSETS_DIR = resolve(DIST_DIR, 'assets');

function findHydrateScript(): string {
  const files = readdirSync(ASSETS_DIR);
  const match = files.find((f) => /^seo-hydrate-.*\.js$/.test(f));
  if (!match) {
    throw new Error(`Could not find emitted seo-hydrate-*.js in ${ASSETS_DIR}`);
  }
  return `/assets/${match}`;
}

async function main() {
  const hydrateScriptPath = findHydrateScript();
  const [spot, fx] = await Promise.all([
    fetchSpot('Coinbase (PAXG)'),
    fetchFx().catch(() => ({ rates: FALLBACK_RATES, source: 'fallback' })),
  ]);
  const sarRate = fx.rates.SAR ?? FALLBACK_RATES.SAR;
  const snapshot = {
    usdPerOz: spot.price,
    sarRate,
    updatedAtMs: spot.time,
    source: spot.source,
  };

  for (const page of SEO_PAGES) {
    const outPath = resolve(DIST_DIR, page.outFile);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, renderSeoPage(page, snapshot, hydrateScriptPath), 'utf8');
  }

  const lastmod = new Date(spot.time).toISOString().slice(0, 10);
  writeFileSync(resolve(DIST_DIR, 'sitemap.xml'), renderSitemapXml(lastmod), 'utf8');
  writeFileSync(resolve(DIST_DIR, 'robots.txt'), renderRobotsTxt(), 'utf8');

  const sar24 = convert(spot.price, sarRate, 'gram', 24).toFixed(2);
  console.log(
    `Prerendered ${SEO_PAGES.length} Arabic SEO pages + sitemap.xml + robots.txt (spot $${spot.price.toFixed(2)}/oz via ${spot.source}, 24K = SAR ${sar24}/g, hydrator ${hydrateScriptPath}).`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
