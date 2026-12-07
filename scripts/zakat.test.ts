import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  NISAB_GRAMS,
  ZAKAT_KARATS,
  ZAKAT_PURITY,
  ZAKAT_RATE,
  ZAKAT_STORAGE_KEY,
  calculateZakat,
  createHolding,
  hasStoredHoldings,
  isZakatKarat,
  loadHoldings,
  parseHoldings,
  sarPerGram24kFromSpot,
  saveHoldings,
  toPureGoldGrams,
  zakatPurity,
  zakatStatusKey,
} from '../src/lib/zakat.ts';
import type { GoldHolding, StorageLike, ZakatKarat } from '../src/lib/zakat.ts';
import { isRtl, tr } from '../src/lib/i18n.ts';
import type { TranslationKey } from '../src/lib/i18n.ts';
import { FALLBACK_RATES, OZ_GRAMS } from '../src/lib/units.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    store,
    getItem(k: string): string | null {
      return store.has(k) ? store.get(k)! : null;
    },
    setItem(k: string, v: string): void {
      store.set(k, v);
    },
  };
}

test('zakat purity conversion uses exact 24k=1.0, 22k=0.916, 21k=0.875, 18k=0.75 and aggregates rows', () => {
  assert.deepEqual(ZAKAT_KARATS, [24, 22, 21, 18]);
  assert.equal(ZAKAT_PURITY[24], 1.0);
  assert.equal(ZAKAT_PURITY[22], 0.916);
  assert.equal(ZAKAT_PURITY[21], 0.875);
  assert.equal(ZAKAT_PURITY[18], 0.75);

  assert.equal(zakatPurity(24), 1.0);
  assert.equal(zakatPurity(22), 0.916);
  assert.equal(zakatPurity(21), 0.875);
  assert.equal(zakatPurity(18), 0.75);

  assert.equal(toPureGoldGrams(100, 24), 100);
  assert.ok(Math.abs(toPureGoldGrams(100, 22) - 91.6) < 1e-12);
  assert.notEqual(toPureGoldGrams(100, 22), 100 * (22 / 24));
  assert.ok(Math.abs(toPureGoldGrams(100, 21) - 87.5) < 1e-12);
  assert.ok(Math.abs(toPureGoldGrams(100, 18) - 75) < 1e-12);

  const holdings: GoldHolding[] = [
    { id: 'h1', grams: 20, karat: 24 }, // 20.0g pure
    { id: 'h2', grams: 50, karat: 22 }, // 45.8g pure
    { id: 'h3', grams: 40, karat: 21 }, // 35.0g pure
    { id: 'h4', grams: 10, karat: 18 }, //  7.5g pure
  ];
  const summary = calculateZakat(holdings, 400);
  assert.equal(summary.holdings.length, 4);
  assert.equal(summary.totalGrams, 120);
  assert.ok(Math.abs(summary.totalPureGrams - 108.3) < 1e-9);
  assert.ok(Math.abs(summary.holdings[1].purity - 0.916) < 1e-12);
  assert.ok(Math.abs(summary.holdings[1].pureGrams - 45.8) < 1e-9);
  assert.ok(Math.abs(summary.holdings[1].valueSar - 45.8 * 400) < 1e-9);
});

test('nisab boundary: exactly 85g pure gold owes 2.5% zakat; below 85g owes no zakat', () => {
  assert.equal(NISAB_GRAMS, 85);
  assert.equal(ZAKAT_RATE, 0.025);
  const price = 400; // SAR per 24K gram

  // Exact boundary at 85.0g pure gold (24K)
  const atBoundary = calculateZakat([{ id: 'b1', grams: 85, karat: 24 }], price);
  assert.equal(atBoundary.nisabGrams, 85);
  assert.equal(atBoundary.nisabSar, 85 * price);
  assert.equal(atBoundary.totalPureGrams, 85);
  assert.equal(atBoundary.meetsNisab, true);
  assert.equal(zakatStatusKey(atBoundary), 'zakat.statusDue');
  assert.ok(Math.abs(atBoundary.totalValueSar - 34_000) < 1e-9);
  assert.ok(Math.abs(atBoundary.zakatDueSar - 850) < 1e-9);
  assert.ok(Math.abs(atBoundary.zakatDuePureGrams - 2.125) < 1e-9);

  // Exact boundary at 85.0g pure gold via mixed karats (100g 18K = 75g + 10g 24K = 10g)
  const mixedBoundary = calculateZakat(
    [
      { id: 'm1', grams: 100, karat: 18 },
      { id: 'm2', grams: 10, karat: 24 },
    ],
    price,
  );
  assert.equal(mixedBoundary.totalPureGrams, 85);
  assert.equal(mixedBoundary.meetsNisab, true);
  assert.equal(zakatStatusKey(mixedBoundary), 'zakat.statusDue');
  assert.ok(Math.abs(mixedBoundary.zakatDueSar - 850) < 1e-9);

  // Just below nisab: 84.99g pure gold -> no zakat due
  const justBelow = calculateZakat([{ id: 'b2', grams: 84.99, karat: 24 }], price);
  assert.equal(justBelow.meetsNisab, false);
  assert.equal(zakatStatusKey(justBelow), 'zakat.statusNoDue');
  assert.equal(justBelow.zakatDueSar, 0);
  assert.equal(justBelow.zakatDuePureGrams, 0);
  assert.ok(Math.abs(justBelow.totalValueSar - 84.99 * price) < 1e-9);

  // Typical below-nisab holding (e.g. 50g 21K = 43.75g pure) -> no zakat due
  const smallBelow = calculateZakat([{ id: 'b3', grams: 50, karat: 21 }], price);
  assert.equal(smallBelow.totalPureGrams, 43.75);
  assert.equal(smallBelow.meetsNisab, false);
  assert.equal(zakatStatusKey(smallBelow), 'zakat.statusNoDue');
  assert.equal(smallBelow.zakatDueSar, 0);
  assert.equal(smallBelow.zakatDuePureGrams, 0);

  // Empty holdings -> no zakat due
  const empty = calculateZakat([], price);
  assert.equal(empty.totalGrams, 0);
  assert.equal(empty.totalPureGrams, 0);
  assert.equal(empty.meetsNisab, false);
  assert.equal(zakatStatusKey(empty), 'zakat.statusNoDue');
  assert.equal(empty.zakatDueSar, 0);
  assert.equal(empty.zakatDuePureGrams, 0);
});

test('2.5% zakat calculation in SAR and grams with fixed prices and sarPerGram24kFromSpot', () => {
  const usdPerOz = 3110.34768;
  const sarRate = FALLBACK_RATES.SAR; // 3.75
  const sarPerGram24k = sarPerGram24kFromSpot(usdPerOz, sarRate);
  assert.ok(Math.abs(sarPerGram24k - (usdPerOz * sarRate) / OZ_GRAMS) < 1e-9);
  assert.ok(Math.abs(sarPerGram24k - 375) < 1e-9);

  // 100g 22K (91.6g pure) + 40g 21K (35g pure) = 126.6g pure gold at 375 SAR/g
  const summary = calculateZakat(
    [
      { id: 'c1', grams: 100, karat: 22 },
      { id: 'c2', grams: 40, karat: 21 },
    ],
    sarPerGram24k,
  );
  const expectedPure = 91.6 + 35;
  const expectedValue = expectedPure * 375;
  const expectedZakatSar = expectedValue * 0.025;
  const expectedZakatGrams = expectedPure * 0.025;

  assert.equal(summary.meetsNisab, true);
  assert.ok(Math.abs(summary.totalPureGrams - expectedPure) < 1e-9);
  assert.ok(Math.abs(summary.totalValueSar - expectedValue) < 1e-6);
  assert.ok(Math.abs(summary.zakatDueSar - expectedZakatSar) < 1e-6);
  assert.ok(Math.abs(summary.zakatDuePureGrams - expectedZakatGrams) < 1e-9);
});

test('invalid, negative, NaN, and non-positive price inputs clamp safely', () => {
  assert.equal(toPureGoldGrams(-10, 24), 0);
  assert.equal(toPureGoldGrams(Number.NaN, 21), 0);
  assert.equal(toPureGoldGrams(Number.POSITIVE_INFINITY, 18), 0);

  assert.equal(sarPerGram24kFromSpot(0, 3.75), 0);
  assert.equal(sarPerGram24kFromSpot(-100, 3.75), 0);
  assert.equal(sarPerGram24kFromSpot(Number.NaN, 3.75), 0);
  assert.equal(sarPerGram24kFromSpot(3000, 0), 0);
  assert.equal(sarPerGram24kFromSpot(3000, -1), 0);
  assert.equal(sarPerGram24kFromSpot(3000, Number.POSITIVE_INFINITY), 0);

  const corruptedHoldings = [
    { id: 'bad-grams-neg', grams: -50, karat: 24 as ZakatKarat },
    { id: 'bad-grams-nan', grams: Number.NaN, karat: 22 as ZakatKarat },
    { id: 'bad-grams-inf', grams: Number.POSITIVE_INFINITY, karat: 21 as ZakatKarat },
    { id: 'bad-karat', grams: 100, karat: 14 as unknown as ZakatKarat },
  ];
  const summary = calculateZakat(corruptedHoldings, 400);
  // Only bad-karat contributes (falls back to 24K = 100g pure)
  assert.equal(summary.totalGrams, 100);
  assert.equal(summary.totalPureGrams, 100);
  assert.equal(summary.holdings[0].pureGrams, 0);
  assert.equal(summary.holdings[1].pureGrams, 0);
  assert.equal(summary.holdings[2].pureGrams, 0);
  assert.equal(summary.holdings[3].karat, 24);
  assert.equal(summary.meetsNisab, true);

  // Non-positive or non-finite sarPerGram24k clamps SAR values to 0 while keeping pure gram nisab intact
  for (const badPrice of [0, -250, Number.NaN, Number.POSITIVE_INFINITY]) {
    const zeroPriceSummary = calculateZakat([{ id: 'p1', grams: 100, karat: 24 }], badPrice);
    assert.equal(zeroPriceSummary.sarPerGram24k, 0);
    assert.equal(zeroPriceSummary.nisabSar, 0);
    assert.equal(zeroPriceSummary.totalValueSar, 0);
    assert.equal(zeroPriceSummary.zakatDueSar, 0);
    assert.equal(zeroPriceSummary.meetsNisab, true);
    assert.equal(zeroPriceSummary.zakatDuePureGrams, 2.5);
  }
});

test('createHolding produces unique IDs and localStorage helpers persist, sanitize, and recover safely', () => {
  const created = Array.from({ length: 50 }, () => createHolding());
  const uniqueIds = new Set(created.map((h) => h.id));
  assert.equal(uniqueIds.size, 50);
  for (const h of created) {
    assert.ok(h.id.length > 0);
    assert.equal(h.grams, 0);
    assert.equal(h.karat, 21);
  }

  const custom = createHolding(18, 12.5);
  assert.equal(custom.karat, 18);
  assert.equal(custom.grams, 12.5);

  const clamped = createHolding(14 as unknown as ZakatKarat, -5);
  assert.equal(clamped.karat, 21);
  assert.equal(clamped.grams, 0);

  assert.equal(isZakatKarat(24), true);
  assert.equal(isZakatKarat(22), true);
  assert.equal(isZakatKarat(21), true);
  assert.equal(isZakatKarat(18), true);
  assert.equal(isZakatKarat(14), false);
  assert.equal(isZakatKarat('24'), false);

  // Storage round-trip
  const storage = createMemoryStorage();
  assert.equal(hasStoredHoldings(storage), false);
  assert.deepEqual(loadHoldings(storage), []);

  const toSave: GoldHolding[] = [
    { id: 'row-1', grams: 35.5, karat: 22 },
    { id: 'row-2', grams: 60, karat: 21 },
  ];
  saveHoldings(toSave, storage);
  assert.equal(hasStoredHoldings(storage), true);
  assert.ok(storage.store.has(ZAKAT_STORAGE_KEY));
  assert.deepEqual(loadHoldings(storage), toSave);

  // Empty array stays explicitly stored so user clearing all rows persists
  saveHoldings([], storage);
  assert.equal(hasStoredHoldings(storage), true);
  assert.deepEqual(loadHoldings(storage), []);

  // parseHoldings sanitizes corrupt JSON, non-arrays, invalid karats, negative/NaN grams, and duplicate/empty IDs
  assert.deepEqual(parseHoldings(null), []);
  assert.deepEqual(parseHoldings(''), []);
  assert.deepEqual(parseHoldings('{not-json'), []);
  assert.deepEqual(parseHoldings('{"grams":10,"karat":24}'), []);

  const messy = JSON.stringify([
    null,
    42,
    { id: 'ok-1', grams: '25.5', karat: 24 },
    { id: 'bad-karat', grams: 100, karat: 14 },
    { id: 'ok-1', grams: 15, karat: 18 }, // duplicate id -> must be regenerated
    { id: '', grams: -10, karat: 22 }, // empty id + negative grams -> regenerated id + 0 grams
  ]);
  const parsed = parseHoldings(messy);
  assert.equal(parsed.length, 3);
  assert.deepEqual(parsed[0], { id: 'ok-1', grams: 25.5, karat: 24 });
  assert.equal(parsed[1].karat, 18);
  assert.equal(parsed[1].grams, 15);
  assert.notEqual(parsed[1].id, 'ok-1');
  assert.ok(parsed[1].id.length > 0);
  assert.equal(parsed[2].karat, 22);
  assert.equal(parsed[2].grams, 0);
  assert.ok(parsed[2].id.length > 0);
  assert.equal(new Set(parsed.map((p) => p.id)).size, 3);

  // Storage access failures do not throw
  const throwingStorage: StorageLike = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('quota exceeded');
    },
  };
  assert.equal(hasStoredHoldings(throwingStorage), false);
  assert.deepEqual(loadHoldings(throwingStorage), []);
  assert.doesNotThrow(() => saveHoldings(toSave, throwingStorage));
});

test('below nisab produces "no zakat due" status message in English and Arabic', () => {
  const belowSummary = calculateZakat([{ id: 'below-1', grams: 60, karat: 21 }], 400);
  assert.ok(belowSummary.totalPureGrams < NISAB_GRAMS);
  assert.equal(belowSummary.meetsNisab, false);
  assert.equal(belowSummary.zakatDueSar, 0);
  assert.equal(belowSummary.zakatDuePureGrams, 0);

  const key = zakatStatusKey(belowSummary);
  assert.equal(key, 'zakat.statusNoDue');

  const enStatus = tr('en', key);
  assert.match(enStatus, /no zakat due/i);

  const arStatus = tr('ar', key);
  assert.ok(arStatus.length > 0 && arStatus !== key);
  assert.match(arStatus, /[\u0600-\u06FF]/);
});

test('all Zakat i18n keys are translated in en, ar, fr, ur with RTL support', () => {
  assert.equal(isRtl('ar'), true);
  assert.equal(isRtl('ur'), true);
  assert.equal(isRtl('en'), false);
  assert.equal(isRtl('fr'), false);

  const zakatKeys: TranslationKey[] = [
    'nav.zakat',
    'home.zakat.title',
    'home.zakat.desc',
    'home.zakat.cta',
    'home.zakat.nisabLabel',
    'zakat.title',
    'zakat.holdingsTitle',
    'zakat.addRow',
    'zakat.empty',
    'zakat.gramsLabel',
    'zakat.gramsPlaceholder',
    'zakat.karatLabel',
    'zakat.karatOption',
    'zakat.removeRow',
    'zakat.pureEq',
    'zakat.rowValue',
    'zakat.totalWeight',
    'zakat.totalPure',
    'zakat.summaryTitle',
    'zakat.livePrice',
    'zakat.karatUsed',
    'zakat.karat24k',
    'zakat.nisabThreshold',
    'zakat.nisabValue',
    'zakat.statusDue',
    'zakat.statusNoDue',
    'zakat.holdingsValue',
    'zakat.zakatDueSar',
    'zakat.zakatDueGrams',
    'zakat.remainingToNisab',
    'zakat.priceUnavailable',
    'zakat.gramsUnit',
  ];

  const tokenOnlyKeys = new Set<TranslationKey>(['zakat.gramsPlaceholder', 'zakat.karatOption']);
  const vars = { karat: 21, pct: 87.5, grams: '85.00', value: 'SAR 34,000' };

  for (const lang of ['en', 'ar', 'fr', 'ur'] as const) {
    for (const key of zakatKeys) {
      const value = tr(lang, key, vars);
      assert.ok(value.trim().length > 0, `Empty translation for ${lang}:${key}`);
      assert.notEqual(value, key, `Untranslated key fallback for ${lang}:${key}`);
      if (lang === 'ar' && !tokenOnlyKeys.has(key)) {
        assert.match(value, /[\u0600-\u06FF]/, `Expected Arabic script for ar:${key}, got "${value}"`);
      }
    }
  }
});

test('Zakat navigation wiring, bilingual no-link note, offline guard, and RTL styles are present', () => {
  const root = process.cwd();
  const appSource = readFileSync(resolve(root, 'src/app.tsx'), 'utf8');
  const homeSource = readFileSync(resolve(root, 'src/pages/Home.tsx'), 'utf8');
  const zakatSource = readFileSync(resolve(root, 'src/pages/Zakat.tsx'), 'utf8');
  const cssSource = readFileSync(resolve(root, 'src/styles.css'), 'utf8');

  // Bottom nav & hash routing in src/app.tsx
  assert.match(appSource, /id:\s*'zakat'/);
  assert.match(appSource, /labelKey:\s*'nav\.zakat'/);
  assert.match(appSource, /tab === 'zakat'\s*&&\s*<Zakat\s*\/>/);
  assert.match(appSource, /href=\{`#\/\$\{x\.id\}`\}/);

  // Reachable from Home screen
  assert.match(homeSource, /<ZakatCard\s*\/>/);
  assert.match(homeSource, /href="#\/zakat"/);

  // Live price store + last updated + offline '—' guard
  assert.match(zakatSource, /from '\.\.\/store\.ts'/);
  assert.match(zakatSource, /timeAgo\(/);
  assert.match(zakatSource, /'—'/);

  // Bilingual hawl/estimate note in English (dir="ltr") and Arabic (dir="rtl") without external links
  assert.match(zakatSource, /<p dir="ltr">[\s\S]*?hawl[\s\S]*?85[\s\S]*?estimate/i);
  assert.match(zakatSource, /<p dir="rtl">[\s\S]*?حول[\s\S]*?85[\s\S]*?تقديرية/);
  assert.equal(/<a\b/i.test(zakatSource), false, 'Zakat page must not include external <a> links');
  assert.equal(/https?:\/\//i.test(zakatSource), false, 'Zakat page must not include external URLs');

  // RTL logical properties and mobile <= 380px support in styles.css
  assert.match(cssSource, /\.zakat-status\s*\{[\s\S]*?border-inline-start:/);
  assert.match(cssSource, /\.zakat-updated\s*\{[\s\S]*?text-align:\s*end;/);
  assert.match(cssSource, /@media\s*\(max-width:\s*380px\)[\s\S]*?\.zakat-row-inputs/);
});

test('floating-point 85g nisab boundary regression: decimal mixtures, repeated 0.1g additions, and large magnitudes', () => {
  // Mixed 22K + 24K rows whose exact decimal pure gold sum is (31.2 + 43.8) * 0.916 + 16.3 = 68.7 + 16.3 = 85.0g
  const fpMixture: GoldHolding[] = [
    { id: '1', grams: 31.2, karat: 22 },
    { id: '2', grams: 43.8, karat: 22 },
    { id: '3', grams: 16.3, karat: 24 },
  ];
  const mixSummary = calculateZakat(fpMixture, 400);
  assert.equal(mixSummary.totalPureGrams, 85);
  assert.equal(mixSummary.meetsNisab, true);
  assert.equal(zakatStatusKey(mixSummary), 'zakat.statusDue');
  assert.equal(mixSummary.zakatDueSar, 850);
  assert.equal(mixSummary.zakatDuePureGrams, 2.125);

  // 850 rows of 0.1g 24K sum to exact 85g pure gold despite IEEE-754 binary float drift
  const manyTenths: GoldHolding[] = Array.from({ length: 850 }, (_, i) => ({
    id: `tenth-${i}`,
    grams: 0.1,
    karat: 24,
  }));
  const tenthsSummary = calculateZakat(manyTenths, 400);
  assert.equal(tenthsSummary.totalPureGrams, 85);
  assert.equal(tenthsSummary.meetsNisab, true);

  // 84.999999999g 24K stays strictly below 85g nisab
  const subNisabSummary = calculateZakat([{ id: 'sub', grams: 84.999999999, karat: 24 }], 400);
  assert.equal(subNisabSummary.meetsNisab, false);
  assert.equal(subNisabSummary.zakatDueSar, 0);
  assert.equal(subNisabSummary.zakatDuePureGrams, 0);

  // Exact decimal purity multiplication & large magnitude preservation
  assert.equal(toPureGoldGrams(100, 22), 91.6);
  const largeSummary = calculateZakat([{ id: 'huge', grams: 1e12, karat: 24 }], 400);
  assert.equal(largeSummary.totalPureGrams, 1e12);
  assert.equal(largeSummary.meetsNisab, true);
});
