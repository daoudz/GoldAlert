import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { convert, toUsdOz, OZ_GRAMS, calculateShopPrice, SHOP_VAT_RATE } from '../src/lib/units.ts';
import {
  sma, ema, rsi, bollinger, holtForecast, analyze, actionGroup, MIN_HOURLY_CANDLES,
  resolveTodayRef, buildTodayCandles, utcDayStart,
} from '../src/lib/analysis.ts';
import { evaluateAlerts } from '../src/lib/alerts.ts';
import { aggregateCandles, raceSources } from '../src/lib/data.ts';
import { DOWNTREND_BOUNCE_I18N, DOWNTREND_SELL_I18N, isRtl, LANGUAGES, tr } from '../src/lib/i18n.ts';
import type { TranslationKey } from '../src/lib/i18n.ts';
import {
  APP_ROUTE_PAGES,
  ENGLISH_HOME_INTRO,
  formatUtcDisplay,
  formatUtcIso,
  injectEnglishHomeHtml,
  OG_IMAGE_AR_URL,
  OG_IMAGE_URL,
  render404Page,
  renderAppRoutePage,
  renderRobotsTxt,
  renderSeoPage,
  renderSitemapXml,
  SEO_PAGES,
  SITE_ORIGIN,
  validatePriceSnapshot,
} from '../src/lib/seo-pages.ts';
import { MAX_CACHE_AGE_MS, resolveSnapshot } from './prerender-seo.ts';
import type { Candle, DisplayPrefs, NotifySettings } from '../src/lib/types.ts';
import './zakat.test.ts';

test('unit & karat conversions round-trip accurately', () => {
  const usdOz = 4000;
  // 24K ounce in USD should equal usdOz
  assert.ok(Math.abs(convert(usdOz, 1, 'ounce', 24) - usdOz) < 1e-9);
  // 24K gram in USD = usdOz / 31.1034768
  const g24 = convert(usdOz, 1, 'gram', 24);
  assert.ok(Math.abs(g24 - usdOz / OZ_GRAMS) < 1e-9);
  // 18K is 75% of 24K
  const g18 = convert(usdOz, 1, 'gram', 18);
  assert.ok(Math.abs(g18 / g24 - 0.75) < 1e-9);
  // Round-trip with SAR (3.75) and 21K tola
  const sarTola21 = convert(usdOz, 3.75, 'tola', 21);
  assert.ok(Math.abs(toUsdOz(sarTola21, 3.75, 'tola', 21) - usdOz) < 1e-6);
});

test('technical indicators & Holt forecast produce valid ranges', () => {
  const vals = Array.from({ length: 100 }, (_, i) => 3000 + i * 5 + Math.sin(i / 2) * 15);
  const s20 = sma(vals, 20);
  assert.equal(s20[18], null);
  assert.ok(s20[19]! > 3000);

  const e20 = ema(vals, 20);
  assert.ok(e20[99]! > e20[20]!);

  const r = rsi(vals, 14);
  const lastR = r[r.length - 1]!;
  assert.ok(lastR >= 0 && lastR <= 100);

  const bb = bollinger(vals, 20, 2);
  assert.ok(bb.upper[99]! > bb.mid[99]! && bb.mid[99]! > bb.lower[99]!);

  const fc = holtForecast(vals, 1_700_000_000, 7);
  assert.equal(fc.length, 7);
  for (const p of fc) {
    assert.ok(p.lo < p.value && p.value < p.hi);
  }
});

test('analyze() detects buy on dip in uptrend and sell on overbought spike', () => {
  const t0 = 1_700_000_000;
  // 220 days of steady uptrend, followed by a sharp 5-day pullback (oversold dip in uptrend)
  const dipCandles: Candle[] = Array.from({ length: 220 }, (_, i) => {
    const base = 3000 + i * 4 - (i > 214 ? (i - 214) * 32 : 0);
    return { time: t0 + i * 86400, open: base + 5, high: base + 12, low: base - 10, close: base };
  });
  const dipRes = analyze({ daily: dipCandles, price: dipCandles[dipCandles.length - 1].close });
  assert.ok(dipRes);
  assert.equal(actionGroup(dipRes.action), 'buy', `Expected buy on uptrend dip, got ${dipRes.action} (${dipRes.score})`);
  assert.ok(dipRes.targets.buyBelow < dipRes.targets.sellAbove);

  // Downtrend with sudden overbought spike
  const spikeCandles: Candle[] = Array.from({ length: 220 }, (_, i) => {
    const base = 4200 - i * 4 + (i > 212 ? (i - 212) * 38 : 0);
    return { time: t0 + i * 86400, open: base - 5, high: base + 12, low: base - 8, close: base };
  });
  const spikeRes = analyze({ daily: spikeCandles, price: spikeCandles[spikeCandles.length - 1].close });
  assert.ok(spikeRes);
  assert.equal(actionGroup(spikeRes.action), 'sell', `Expected sell on downtrend spike, got ${spikeRes.action} (${spikeRes.score})`);
});

test('evaluateAlerts fires once per threshold and re-arms cleanly', () => {
  const display: DisplayPrefs = { currency: 'USD', unit: 'ounce', karat: 24 };
  const notify: NotifySettings = {
    enabled: true,
    bigMovePct: 1,
    signals: true,
    targets: [{ id: 't1', direction: 'below', price: 3950, currency: 'USD', unit: 'ounce', karat: 24, createdAt: 1 }],
  };
  const now = Date.UTC(2026, 9, 24, 10, 0, 0);

  // 1.5% drop from 4000 -> 3940 triggers both big-move and target-below-3950
  const r1 = evaluateAlerts(
    { price: 3940, prevClose: 4000, rates: { USD: 1 }, now, action: 'hold' },
    notify,
    display,
    { lastAction: 'hold' },
  );
  assert.equal(r1.messages.length, 2);
  assert.ok(r1.messages.some((m) => m.kind === 'move'));
  assert.ok(r1.messages.some((m) => m.kind === 'target'));

  // Calling again at the same price does NOT duplicate alerts
  const r2 = evaluateAlerts(
    { price: 3940, prevClose: 4000, rates: { USD: 1 }, now: now + 60_000, action: 'hold' },
    notify,
    display,
    r1.state,
  );
  assert.equal(r2.messages.length, 0);

  // Switching from hold -> buy triggers a signal alert
  const r3 = evaluateAlerts(
    { price: 3940, prevClose: 4000, rates: { USD: 1 }, now: now + 120_000, action: 'buy' },
    notify,
    display,
    r2.state,
  );
  assert.equal(r3.messages.length, 1);
  assert.equal(r3.messages[0].kind, 'signal');
});

test('i18n supports English, Arabic, French, and Urdu with RTL detection', () => {
  assert.deepEqual(LANGUAGES.map((l) => l.code), ['en', 'ar', 'fr', 'ur']);
  assert.equal(isRtl('en'), false);
  assert.equal(isRtl('fr'), false);
  assert.equal(isRtl('ar'), true);
  assert.equal(isRtl('ur'), true);

  for (const lang of ['en', 'ar', 'fr', 'ur'] as const) {
    assert.ok(tr(lang, 'nav.home').length > 0);
    assert.ok(tr(lang, 'home.calc.title').length > 0);
    assert.ok(tr(lang, 'advice.disclaimer').length > 0);
  }

  const t0 = 1_700_000_000;
  const candles: Candle[] = Array.from({ length: 100 }, (_, i) => {
    const base = 3000 + i * 3;
    return { time: t0 + i * 86400, open: base, high: base + 10, low: base - 10, close: base };
  });

  for (const lang of ['ar', 'fr', 'ur'] as const) {
    const res = analyze({ daily: candles, price: candles[candles.length - 1].close, lang });
    assert.ok(res);
    assert.equal(res.factors.length, 5);
    const alerts = evaluateAlerts(
      { price: 2900, prevClose: 3000, rates: { USD: 1 }, now: Date.now(), action: 'buy' },
      { enabled: true, bigMovePct: 1, signals: true, targets: [] },
      { lang, currency: 'USD', unit: 'gram', karat: 24 },
      { lastAction: 'hold' },
    );
    assert.equal(alerts.messages.length, 2);
  }
});

test('mixed-source 1-day change below threshold does NOT create a big-move alert', () => {
  const display: DisplayPrefs = { currency: 'USD', unit: 'ounce', karat: 24 };
  const notify: NotifySettings = { enabled: true, bigMovePct: 1, signals: true, targets: [] };
  const now = Date.UTC(2026, 11, 6, 12, 0, 0);

  // XAU spot is 3795 (+1.20% vs PAXG prevClose 3750), while real PAXG close is 3756 (+0.16% < 1% threshold)
  const mixedWithCandle = evaluateAlerts(
    {
      price: 3795,
      prevClose: 3750,
      candleClose: 3756,
      priceSource: 'gold-api.com',
      candleSource: 'Kraken (PAXG)',
      rates: { USD: 1 },
      now,
      action: 'hold',
    },
    notify,
    display,
    { lastAction: 'hold' },
  );
  assert.equal(mixedWithCandle.messages.length, 0, 'Mixed-source quote must not trigger false +1.2% move alert');

  // Mixed sources without candleClose must also suppress big-move alerts
  const mixedWithoutCandle = evaluateAlerts(
    {
      price: 3795,
      prevClose: 3750,
      priceSource: 'gold-api.com',
      candleSource: 'Kraken (PAXG)',
      rates: { USD: 1 },
      now,
      action: 'hold',
    },
    notify,
    display,
    { lastAction: 'hold' },
  );
  assert.equal(mixedWithoutCandle.messages.length, 0, 'Mixed-source without single-feed close must suppress move alert');

  // Same-source genuine +1.33% move DOES fire
  const sameFeedMove = evaluateAlerts(
    {
      price: 3800,
      prevClose: 3750,
      priceSource: 'Kraken (PAXG)',
      candleSource: 'Kraken (PAXG)',
      rates: { USD: 1 },
      now,
      action: 'hold',
    },
    notify,
    display,
    { lastAction: 'hold' },
  );
  assert.equal(sameFeedMove.messages.length, 1);
  assert.equal(sameFeedMove.messages[0].kind, 'move');
});

test('analyze() refuses to overwrite last daily close with a price from a different feed', () => {
  const t0 = 1_700_000_000;
  const daily: Candle[] = Array.from({ length: 120 }, (_, i) => {
    const c = 3700 + (i === 118 ? 50 : i === 119 ? 56.4 : (i % 5) * 2);
    return { time: t0 + i * 86400, open: c - 2, high: c + 5, low: c - 5, close: c };
  });
  // prevClose = 3750, last PAXG close = 3756.4 (+0.17%), foreign feed price = 3795 (+1.20%)
  const res = analyze({
    daily,
    price: 3795,
    priceSource: 'gold-api.com',
    candleSource: 'Kraken (PAXG)',
  });
  assert.ok(res);
  assert.equal(res.stats.price, 3756.4);
  assert.ok(Math.abs(res.stats.change1d - (3756.4 / 3750 - 1)) < 1e-9);
});

test('aggregateCandles aggregates four 3600s candles into one 4h candle and raceSources runs in parallel', async () => {
  const base = Date.UTC(2026, 0, 1, 0, 0, 0) / 1000; // aligned on 4h boundary
  const hourly: Candle[] = [
    { time: base + 0 * 3600, open: 3700, high: 3710, low: 3695, close: 3705 },
    { time: base + 1 * 3600, open: 3705, high: 3725, low: 3701, close: 3720 },
    { time: base + 2 * 3600, open: 3720, high: 3722, low: 3688, close: 3690 },
    { time: base + 3 * 3600, open: 3690, high: 3715, low: 3689, close: 3712 },
    { time: base + 4 * 3600, open: 3712, high: 3730, low: 3710, close: 3728 },
    { time: base + 5 * 3600, open: 3728, high: 3740, low: 3720, close: 3735 },
    { time: base + 6 * 3600, open: 3735, high: 3738, low: 3715, close: 3718 },
    { time: base + 7 * 3600, open: 3718, high: 3725, low: 3705, close: 3722 },
  ];
  const fourHour = aggregateCandles(hourly, 14400);
  assert.equal(fourHour.length, 2);
  assert.deepEqual(fourHour[0], { time: base, open: 3700, high: 3725, low: 3688, close: 3712 });
  assert.deepEqual(fourHour[1], { time: base + 14400, open: 3712, high: 3740, low: 3705, close: 3722 });

  const raced = await raceSources<number>([
    { source: 'slow-fail', run: async () => { throw new Error('blocked'); } },
    { source: 'fast-ok', run: async () => 3770 },
  ]);
  assert.equal(raced.source, 'fast-ok');
  assert.equal(raced.value, 3770);
});

test('downtrend short bounce shows wait headline, targets stay valid, forecast flat < 1 sigma, and confidence is categorical', () => {
  const t0 = 1_700_000_000;
  // 220 days sliding down so SMA50 < SMA200, with a mild 5-day bounce above SMA20 while still well below SMA50
  const bounceCandles: Candle[] = Array.from({ length: 220 }, (_, i) => {
    let close = 4500 - i * 4 + Math.sin(i) * 8;
    if (i >= 195 && i < 215) close -= (i - 195) * 6; // dip
    if (i >= 215) close = 4500 - 214 * 4 - 19 * 6 + (i - 214) * 18; // short bounce above SMA20, still < SMA50
    return { time: t0 + i * 86400, open: close - 4, high: close + 10, low: close - 10, close };
  });

  for (const lang of ['en', 'ar', 'fr', 'ur'] as const) {
    const res = analyze({ daily: bounceCandles, price: bounceCandles[bounceCandles.length - 1].close, lang });
    assert.ok(res);
    assert.ok(res.stats.price > res.stats.sma20, 'price should be above SMA20');
    assert.ok(res.stats.price < res.stats.sma50, 'price should be below SMA50');
    assert.equal(res.action, 'hold');
    assert.equal(res.headline, DOWNTREND_BOUNCE_I18N[lang].headline);
    assert.ok(res.targets.sellAbove > res.stats.price, 'SELL target must never be below current price');
    assert.ok(res.targets.buyBelow < res.stats.price, 'BUY target must never be above current price');
    assert.ok(['low', 'medium', 'high'].includes(res.confidenceLevel));
    if (lang === 'en') {
      const allText = [res.headline, res.summary, ...res.factors.map((f) => `${f.title} ${f.detail}`)].join(' ');
      assert.ok(!/more expensive than usual|prices look stretched|prices look high/i.test(allText));
    }
  }

  // Flat market where |forecastChange| < 1 daily sigma -> forecastFlat must be true and shown as flat
  const noisyFlat: Candle[] = Array.from({ length: 120 }, (_, i) => {
    const close = 3750 + (i % 2 === 0 ? 35 : -35);
    return { time: t0 + i * 86400, open: close - 5, high: close + 15, low: close - 15, close };
  });
  const flatRes = analyze({ daily: noisyFlat, price: noisyFlat[noisyFlat.length - 1].close });
  assert.ok(flatRes);
  assert.ok(Math.abs(flatRes.forecastChange) < flatRes.stats.vol);
  assert.equal(flatRes.forecastFlat, true);
  assert.match(flatRes.factors.find((f) => f.id === 'forecast')!.title, /flat/i);
});

test('hourly patterns use UTC and remain hidden until >= 12 weeks (2016h) of data', () => {
  const t0 = Date.UTC(2026, 0, 1, 0, 0, 0) / 1000;
  const daily: Candle[] = Array.from({ length: 120 }, (_, i) => {
    const c = 3600 + i * 2;
    return { time: t0 + i * 86400, open: c, high: c + 5, low: c - 5, close: c };
  });

  // 1000 hours (~6 weeks < 12 weeks) -> must be hidden
  const shortHourly: Candle[] = Array.from({ length: 1000 }, (_, i) => {
    const t = t0 + i * 3600;
    const utcHour = new Date(t * 1000).getUTCHours();
    const c = 3600 + (utcHour === 14 ? -20 : 0);
    return { time: t, open: c, high: c + 2, low: c - 2, close: c };
  });
  const resShort = analyze({ daily, hourly: shortHourly, price: daily[daily.length - 1].close });
  assert.ok(resShort);
  assert.equal(resShort.best.hours.length, 0);
  assert.equal(resShort.best.cheapestHour, null);

  // 2100 hours (> 12 weeks = 2016 hours) with UTC hour 14 systematically cheapest
  assert.equal(MIN_HOURLY_CANDLES, 2016);
  const fullHourly: Candle[] = Array.from({ length: 2100 }, (_, i) => {
    const t = t0 + i * 3600;
    const utcHour = new Date(t * 1000).getUTCHours();
    const c = 3600 + (utcHour === 14 ? -25 : 0);
    return { time: t, open: c, high: c + 2, low: c - 2, close: c };
  });
  const resFull = analyze({ daily, hourly: fullHourly, price: daily[daily.length - 1].close });
  assert.ok(resFull);
  assert.equal(resFull.best.hours.length, 24);
  assert.equal(resFull.best.cheapestHour, 14);
});

test('shop-price calculator applies making charge / premium and 15% VAT accurately', () => {
  assert.equal(SHOP_VAT_RATE, 0.15);
  const usdOz = 3770;
  // 10g of 21K in SAR (3.75) + 25 SAR/g making charge + 15% VAT
  const unitPrice = convert(usdOz, 3.75, 'gram', 21);
  const b1 = calculateShopPrice({
    usdPerOz: usdOz,
    rate: 3.75,
    weight: 10,
    unit: 'gram',
    karat: 21,
    making: 25,
    makingMode: 'per-unit',
    includeVat: true,
  });
  assert.ok(Math.abs(b1.metalValue - unitPrice * 10) < 1e-6);
  assert.ok(Math.abs(b1.makingTotal - 250) < 1e-6);
  assert.ok(Math.abs(b1.vatAmount - (unitPrice * 10 + 250) * 0.15) < 1e-6);
  assert.ok(Math.abs(b1.total - (unitPrice * 10 + 250) * 1.15) < 1e-6);

  // Percentage premium mode (8%) without VAT
  const b2 = calculateShopPrice({
    usdPerOz: usdOz,
    rate: 1,
    weight: 1,
    unit: 'ounce',
    karat: 24,
    making: 8,
    makingMode: 'percent',
    includeVat: false,
  });
  assert.ok(Math.abs(b2.metalValue - 3770) < 1e-6);
  assert.ok(Math.abs(b2.makingTotal - 3770 * 0.08) < 1e-6);
  assert.equal(b2.vatAmount, 0);
  assert.ok(Math.abs(b2.total - 3770 * 1.08) < 1e-6);

  // Edge cases: zero/negative/NaN inputs clamp safely to 0
  const bZero = calculateShopPrice({ usdPerOz: usdOz, rate: 3.75, weight: -5, unit: 'gram', karat: 24, making: NaN });
  assert.equal(bZero.total, 0);
});

test('all new i18n keys and downtrend strings are translated in en, ar, fr, and ur', () => {
  const keys: TranslationKey[] = [
    'conf.low',
    'conf.medium',
    'conf.high',
    'home.calc.making',
    'home.calc.vatToggle',
    'home.calc.vatLine',
    'home.calc.shopTotal',
    'advice.targetReached',
    'advice.flat',
    'settings.dataNote',
    'nav.alerts',
  ];
  for (const lang of ['en', 'ar', 'fr', 'ur'] as const) {
    for (const key of keys) {
      const val = tr(lang, key, { source: 'Kraken (PAXG)', pct: '+0.20%', currency: 'SAR', unit: 'g' });
      assert.ok(val.length > 0 && val !== key, `Missing translation for ${lang}:${key}`);
    }
    assert.ok(DOWNTREND_BOUNCE_I18N[lang].headline.length > 0);
    assert.ok(DOWNTREND_SELL_I18N[lang].sell.headline.length > 0);
    assert.ok(DOWNTREND_SELL_I18N[lang]['strong-sell'].headline.length > 0);
  }
});

test('today change uses previous daily close (or current UTC day open) vs live price across a new-day candle', () => {
  const dayStart = (y: number, m: number, d: number) => Date.UTC(y, m, d, 0, 0, 0) / 1000;
  const dec6 = dayStart(2026, 11, 6);
  const dec7 = dayStart(2026, 11, 7);
  const dec8 = dayStart(2026, 11, 8);
  const nowDec7 = Date.UTC(2026, 11, 7, 0, 15, 0); // 00:15 UTC on Dec 7

  assert.equal(utcDayStart(nowDec7), dec7);

  // 120 daily candles ending on Dec 6: Dec 5 closed at 3700, Dec 6 closed at 3750 (wide range 3680..3820)
  const dailyUpToDec6: Candle[] = Array.from({ length: 120 }, (_, i) => {
    const t = dec6 - (119 - i) * 86400;
    if (i === 118) return { time: t, open: 3690, high: 3710, low: 3685, close: 3700 };
    if (i === 119) return { time: t, open: 3700, high: 3820, low: 3680, close: 3750 };
    const c = 3650 + (i % 7) * 5;
    return { time: t, open: c - 2, high: c + 5, low: c - 5, close: c };
  });

  // 1) New UTC day (Dec 7) BEFORE the Dec 7 daily candle has arrived:
  //    prevClose must be Dec 6 close (3750), NOT Dec 5 close (3700).
  const livePrice = 3765;
  const refBefore = resolveTodayRef(dailyUpToDec6, nowDec7);
  assert.ok(refBefore);
  assert.equal(refBefore.hasTodayCandle, false);
  assert.equal(refBefore.dayStart, dec7);
  assert.equal(refBefore.prevClose, 3750);

  const resBefore = analyze({ daily: dailyUpToDec6, price: livePrice, now: nowDec7 });
  assert.ok(resBefore);
  assert.equal(resBefore.stats.prevClose, 3750);
  assert.equal(resBefore.stats.price, livePrice);
  assert.ok(Math.abs(resBefore.stats.change1d - (livePrice / 3750 - 1)) < 1e-9);
  assert.equal(resBefore.stats.dayHigh, 3765);
  assert.equal(resBefore.stats.dayLow, 3750);
  assert.equal(resBefore.forecast[0].time, dec8);

  // 2) New UTC day (Dec 7) AFTER the new-day candle arrives:
  //    prevClose is still 3750, live price (3765) overrides stale candle close (3758).
  const newDayCandle: Candle = { time: dec7, open: 3750, high: 3768, low: 3748, close: 3758 };
  const dailyWithNewDay = [...dailyUpToDec6, newDayCandle];
  const refAfter = resolveTodayRef(dailyWithNewDay, nowDec7);
  assert.ok(refAfter);
  assert.equal(refAfter.hasTodayCandle, true);
  assert.equal(refAfter.dayStart, dec7);
  assert.equal(refAfter.prevClose, 3750);

  const resAfter = analyze({ daily: dailyWithNewDay, price: livePrice, now: nowDec7 });
  assert.ok(resAfter);
  assert.equal(resAfter.stats.prevClose, 3750);
  assert.equal(resAfter.stats.price, livePrice);
  assert.ok(Math.abs(resAfter.stats.change1d - (livePrice / 3750 - 1)) < 1e-9);
  assert.equal(resAfter.stats.dayHigh, 3768);
  assert.equal(resAfter.stats.dayLow, 3748);

  // 3) Single-candle fallback uses current UTC day's open; empty returns null.
  assert.equal(resolveTodayRef([], nowDec7), null);
  const singleRef = resolveTodayRef([{ time: dec7, open: 3752, high: 3760, low: 3749, close: 3758 }], nowDec7);
  assert.ok(singleRef);
  assert.equal(singleRef.prevClose, 3752);

  // 4) Hourly candles on the new UTC day contribute to dayHigh/dayLow before daily candle arrives.
  const hourlyDec7: Candle[] = [
    { time: dec6 + 23 * 3600, open: 3740, high: 3900, low: 3600, close: 3750 }, // yesterday - must be excluded
    { time: dec7, open: 3751, high: 3772, low: 3746, close: 3760 }, // today
  ];
  const resWithHourly = analyze({ daily: dailyUpToDec6, hourly: hourlyDec7, price: livePrice, now: nowDec7 });
  assert.ok(resWithHourly);
  assert.equal(resWithHourly.stats.dayHigh, 3772);
  assert.equal(resWithHourly.stats.dayLow, 3746);

  // 5) Mixed-source live price on a new UTC day must not fabricate a today move.
  const resMixed = analyze({
    daily: dailyUpToDec6,
    price: 3900,
    now: nowDec7,
    priceSource: 'gold-api.com',
    candleSource: 'Kraken (PAXG)',
  });
  assert.ok(resMixed);
  assert.equal(resMixed.stats.price, 3750);
  assert.equal(resMixed.stats.change1d, 0);

  // 6) Chart 1D builder stays anchored to previous daily close both before and after today's 15m candles arrive.
  const yesterdayIntraday: Candle[] = [
    { time: dec6 + 23 * 3600, open: 3740, high: 3752, low: 3738, close: 3748 },
    { time: dec6 + 23 * 3600 + 2700, open: 3748, high: 3751, low: 3745, close: 3750 },
  ];
  const chartBefore15m = buildTodayCandles(yesterdayIntraday, dailyUpToDec6, livePrice, nowDec7);
  assert.equal(chartBefore15m.length, 2);
  assert.equal(chartBefore15m[0].close, 3750);
  assert.equal(chartBefore15m[1].close, livePrice);
  assert.ok(Math.abs(livePrice / chartBefore15m[0].close - 1 - resAfter.stats.change1d) < 1e-9);

  const intradayWithNewDay: Candle[] = [
    ...yesterdayIntraday,
    { time: dec7, open: 3750, high: 3762, low: 3749, close: 3760 },
  ];
  const chartAfter15m = buildTodayCandles(intradayWithNewDay, dailyWithNewDay, livePrice, nowDec7);
  assert.equal(chartAfter15m.length, 2);
  assert.equal(chartAfter15m[0].time, dec7 - 900);
  assert.equal(chartAfter15m[0].close, 3750);
  assert.equal(chartAfter15m[1].time, dec7);
  assert.ok(Math.abs(livePrice / chartAfter15m[0].close - 1 - resAfter.stats.change1d) < 1e-9);

  // 7) Missing-day gap before today's new-day candle (e.g. Dec 5 -> Dec 7, missing Dec 6):
  //    must use current UTC day's open (3756), NOT 2 days ago's close (3700).
  const dailyUpToDec5 = dailyUpToDec6.slice(0, -1); // ends on Dec 5 (close 3700)
  const gappedNewDay: Candle = { time: dec7, open: 3756, high: 3770, low: 3752, close: 3760 };
  const dailyWithGap = [...dailyUpToDec5, gappedNewDay];
  const refGap = resolveTodayRef(dailyWithGap, nowDec7);
  assert.ok(refGap);
  assert.equal(refGap.hasTodayCandle, true);
  assert.equal(refGap.prevClose, 3756);

  const resGap = analyze({ daily: dailyWithGap, price: livePrice, now: nowDec7 });
  assert.ok(resGap);
  assert.equal(resGap.stats.prevClose, 3756);
  assert.ok(Math.abs(resGap.stats.change1d - (livePrice / 3756 - 1)) < 1e-9);

  const chartGap = buildTodayCandles(intradayWithNewDay, dailyWithGap, livePrice, nowDec7);
  assert.equal(chartGap[0].close, 3756);

  // 8) Stale daily cache (ends 2 days ago on Dec 5, close 3700) when today's hourly/15m candles exist:
  //    must use today's UTC open (3751 / 3750) rather than the 2-day-old daily close (3700).
  const resStaleWithHourly = analyze({ daily: dailyUpToDec5, hourly: hourlyDec7, price: livePrice, now: nowDec7 });
  assert.ok(resStaleWithHourly);
  assert.equal(resStaleWithHourly.stats.prevClose, 3751);
  assert.ok(Math.abs(resStaleWithHourly.stats.change1d - (livePrice / 3751 - 1)) < 1e-9);

  const chartStaleWith15m = buildTodayCandles(intradayWithNewDay, dailyUpToDec5, livePrice, nowDec7);
  assert.equal(chartStaleWith15m[0].close, 3750);
});

test('Coinbase PAXG actual API response shape (last candle = today UTC) computes real Today change and strips phantom future bar', () => {
  // Exact Coinbase Exchange /products/PAXG-USD/candles?granularity=86400 tuple shape: [time, low, high, open, close, volume]
  // Captured 2026-12-07T06:40:16Z where spot === today's live candle close (3740.81) and yesterday's close is 3782.80.
  const dec7 = Date.UTC(2026, 11, 7) / 1000;
  const nowDec7 = Date.UTC(2026, 11, 7, 6, 40, 16);
  const rawCoinbaseTail: [number, number, number, number, number, number][] = [
    [dec7, 3722.6, 3791.68, 3781.67, 3740.81, 120.5], // today UTC (2026-12-07)
    [dec7 - 86400, 3747.44, 3786.9, 3749.4, 3782.8, 210.1], // yesterday UTC (2026-12-06)
    [dec7 - 2 * 86400, 3740.0, 3760.0, 3750.33, 3749.41, 180.0], // 2026-12-05
  ];

  // Build 80 daily candles ending with the exact Coinbase rows (parsed & sorted ascending like coinbaseCandles)
  const history: Candle[] = Array.from({ length: 77 }, (_, i) => {
    const t = dec7 - (79 - i) * 86400;
    const p = 3650 + i * 1.2;
    return { time: t, open: p - 3, high: p + 8, low: p - 8, close: p };
  });
  const parsedTail: Candle[] = rawCoinbaseTail
    .map((k) => ({ time: k[0], low: k[1], high: k[2], open: k[3], close: k[4] }))
    .sort((a, b) => a.time - b.time);
  const daily = [...history, ...parsedTail];

  const liveSpot = 3740.81;
  const expectedChange = liveSpot / 3782.8 - 1; // -1.1100%

  const res = analyze({
    daily,
    price: liveSpot,
    now: nowDec7,
    priceSource: 'Coinbase (PAXG)',
    candleSource: 'Coinbase (PAXG)',
  });
  assert.ok(res);
  assert.equal(res.stats.price, 3740.81);
  assert.equal(res.stats.prevClose, 3782.8);
  assert.ok(Math.abs(res.stats.change1d - expectedChange) < 1e-9, `Expected ${expectedChange}, got ${res.stats.change1d}`);
  assert.notEqual(res.stats.change1d, 0);

  // Regression guard: if an upstream API ever appends a phantom tomorrow candle (dec7 + 86400),
  // analyze() and resolveTodayRef() must ignore it instead of comparing liveSpot against today's close (0.00%).
  const withPhantomTomorrow: Candle[] = [
    ...daily,
    { time: dec7 + 86400, low: 3749.4, high: 3749.4, open: 3749.4, close: 3749.4 },
  ];
  const refPhantom = resolveTodayRef(withPhantomTomorrow, nowDec7);
  assert.ok(refPhantom);
  assert.equal(refPhantom.dayStart, dec7);
  assert.equal(refPhantom.prevClose, 3782.8);

  const resPhantom = analyze({
    daily: withPhantomTomorrow,
    price: liveSpot,
    now: nowDec7,
    priceSource: 'Coinbase (PAXG)',
    candleSource: 'Coinbase (PAXG)',
  });
  assert.ok(resPhantom);
  assert.equal(resPhantom.stats.price, 3740.81);
  assert.equal(resPhantom.stats.prevClose, 3782.8);
  assert.ok(Math.abs(resPhantom.stats.change1d - expectedChange) < 1e-9);
});

test('custom domain root configuration uses base "/" and https://goldalert.live without legacy paths', () => {
  const root = process.cwd();
  const forbidden = new RegExp('github\\.io|/GoldAlert/', 'i');
  const filesToCheck = [
    'vite.config.ts',
    'index.html',
    'package.json',
    'README.md',
    '.github/workflows/alerts.yml',
    '.github/workflows/deploy.yml',
    'scripts/check-alerts.ts',
    'src/notify.ts',
    'src/sw.ts',
  ];

  for (const rel of filesToCheck) {
    const content = readFileSync(resolve(root, rel), 'utf8');
    assert.equal(forbidden.test(content), false, `Legacy URL/path still present in ${rel}`);
  }

  const viteCfg = readFileSync(resolve(root, 'vite.config.ts'), 'utf8');
  assert.match(viteCfg, /base:\s*'\/'/);
  assert.match(viteCfg, /start_url:\s*'\/'/);
  assert.match(viteCfg, /scope:\s*'\/'/);

  const html = readFileSync(resolve(root, 'index.html'), 'utf8');
  assert.match(html, /<link rel="canonical" href="https:\/\/goldalert\.live\/"\s*\/>/);
  assert.match(html, /href="\/favicon\.ico"/);

  const alertsWorkflow = readFileSync(resolve(root, '.github/workflows/alerts.yml'), 'utf8');
  assert.match(alertsWorkflow, /APP_URL:\s*https:\/\/goldalert\.live/);

  const notifySrc = readFileSync(resolve(root, 'src/notify.ts'), 'utf8');
  assert.match(notifySrc, /PUBLIC_APP_URL\s*=\s*'https:\/\/goldalert\.live'/);
  assert.match(notifySrc, /click:\s*PUBLIC_APP_URL/);
});

test('prerendered Arabic Saudi SEO pages, sitemap.xml, and robots.txt generate valid metadata and prices', () => {
  assert.equal(SEO_PAGES.length, 10);
  const paths = SEO_PAGES.map((p) => p.path);
  assert.deepEqual(paths, [
    '/ar/',
    '/ar/saudi/24k/',
    '/ar/saudi/22k/',
    '/ar/saudi/21k/',
    '/ar/saudi/18k/',
    '/ar/saudi/riyadh/',
    '/ar/saudi/jeddah/',
    '/ar/saudi/dammam/',
    '/ar/saudi/makkah/',
    '/ar/saudi/madinah/',
  ]);

  const snap = { usdPerOz: 3750, sarRate: 3.75, updatedAtMs: Date.UTC(2026, 11, 8, 1, 0, 0), source: 'Coinbase (PAXG)' };
  const titles = new Set<string>();
  const descriptions = new Set<string>();

  for (const page of SEO_PAGES) {
    const html = renderSeoPage(page, snap, '/assets/seo-hydrate-test.js');
    const canonical = `${SITE_ORIGIN}${page.path}`;
    assert.match(html, /<html lang="ar" dir="rtl"/);
    assert.ok(html.includes(`<link rel="canonical" href="${canonical}" />`));
    assert.ok(html.includes(`<link rel="alternate" hreflang="ar-SA" href="${canonical}" />`));
    assert.ok(html.includes(`<link rel="alternate" hreflang="en" href="${SITE_ORIGIN}/" />`));
    assert.ok(html.includes(`<meta property="og:image" content="${OG_IMAGE_AR_URL}" />`));
    assert.ok(html.includes('<meta property="og:image:width" content="1200" />'));
    assert.ok(html.includes('<meta property="og:image:height" content="630" />'));
    assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image" />'));
    assert.ok(html.includes(`"dateModified":"${formatUtcIso(snap.updatedAtMs)}"`));
    assert.ok(
      html.includes(
        `Updated: <time data-gold-updated-utc="1" datetime="${formatUtcIso(snap.updatedAtMs)}">${formatUtcDisplay(snap.updatedAtMs)}</time>`,
      ),
    );
    assert.equal(html.includes(`<span data-gold-updated="1">تحديث الآن · ${snap.source}</span>`), false);
    assert.ok(html.includes(`href="${SITE_ORIGIN}/zakat/"`));
    assert.ok(html.includes(`href="${SITE_ORIGIN}/advice/"`));
    assert.ok(html.includes(`href="${SITE_ORIGIN}/alerts/"`));
    assert.ok(html.includes(`href="${SITE_ORIGIN}/chart/"`));
    assert.equal(html.includes('/#/'), false);
    assert.match(html, /[\u0600-\u06FF]/);
    assert.match(html, /452\.12/); // 3750 * 3.75 / 31.1034768 = 452.12 SAR/g 24K
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1] ?? '';
    const desc = html.match(/<meta name="description" content="([^"]+)"/)?.[1] ?? '';
    assert.ok(title.length > 0 && !titles.has(title));
    assert.ok(desc.length > 0 && !descriptions.has(desc));
    titles.add(title);
    descriptions.add(desc);
    for (const target of SEO_PAGES) {
      assert.ok(html.includes(`href="${SITE_ORIGIN}${target.path}"`));
    }
  }

  const lastmod = formatUtcIso(snap.updatedAtMs);
  const sitemap = renderSitemapXml(lastmod);
  assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}/</loc>`));
  assert.ok(sitemap.includes(`<lastmod>${lastmod}</lastmod>`));
  for (const route of APP_ROUTE_PAGES) {
    assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}${route.path}</loc>`));
  }
  for (const page of SEO_PAGES) {
    assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}${page.path}</loc>`));
  }

  const robots = renderRobotsTxt();
  assert.match(robots, /Allow: \//);
  assert.ok(robots.includes(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`));
});

test('price snapshot validation rejects zero, negative, NaN, and empty values', () => {
  const valid = { usdPerOz: 3750, sarRate: 3.75, updatedAtMs: Date.UTC(2026, 11, 8, 5, 7, 0), source: 'Coinbase (PAXG)' };
  assert.doesNotThrow(() => validatePriceSnapshot(valid));
  assert.throws(() => validatePriceSnapshot({ ...valid, usdPerOz: 0 }));
  assert.throws(() => validatePriceSnapshot({ ...valid, usdPerOz: -100 }));
  assert.throws(() => validatePriceSnapshot({ ...valid, usdPerOz: Number.NaN }));
  assert.throws(() => validatePriceSnapshot({ ...valid, sarRate: 0 }));
  assert.throws(() => validatePriceSnapshot({ ...valid, source: '' }));
});

test('prerendered English home, clean app routes, and custom 404 meet SEO and routing requirements', () => {
  const words = ENGLISH_HOME_INTRO.trim().split(/\s+/).length;
  assert.ok(words >= 80 && words <= 150, `ENGLISH_HOME_INTRO must be 80-150 words, got ${words}`);

  const snap = { usdPerOz: 3750, sarRate: 3.75, updatedAtMs: Date.UTC(2026, 11, 8, 5, 7, 0), source: 'Coinbase (PAXG)' };
  const indexTemplate = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
  const homeHtml = injectEnglishHomeHtml(indexTemplate, snap);
  assert.match(homeHtml, /<html lang="en"/);
  assert.equal((homeHtml.match(/<h1\b/gi) ?? []).length, 1);
  assert.match(homeHtml, /452\.12/); // 24K SAR/g
  assert.ok(homeHtml.includes('24K') && homeHtml.includes('22K') && homeHtml.includes('21K') && homeHtml.includes('18K'));
  assert.ok(homeHtml.includes('href="/zakat/"'));
  assert.ok(homeHtml.includes('href="/advice/"'));
  assert.ok(homeHtml.includes('href="/alerts/"'));
  assert.ok(homeHtml.includes('href="/ar/"'));
  assert.ok(homeHtml.includes(`Updated: <time datetime="${formatUtcIso(snap.updatedAtMs)}">${formatUtcDisplay(snap.updatedAtMs)}</time>`));
  assert.ok(homeHtml.includes(`<meta property="og:image" content="${OG_IMAGE_URL}" />`));
  assert.equal(/needs JavaScript/i.test(homeHtml), false);
  assert.equal(/SAR[\s\u00a0][\d,.]+\/g[^"]*in SAR/i.test(homeHtml), false);

  // Idempotency: re-running injectEnglishHomeHtml on already-prerendered HTML must succeed cleanly
  const snap2 = { ...snap, usdPerOz: 3800, updatedAtMs: Date.UTC(2026, 11, 8, 6, 7, 0) };
  const homeHtml2 = injectEnglishHomeHtml(homeHtml, snap2);
  assert.equal((homeHtml2.match(/<h1\b/gi) ?? []).length, 1);
  assert.equal((homeHtml2.match(/application\/ld\+json/g) ?? []).length, 1);
  assert.ok(homeHtml2.includes(`"dateModified":"${formatUtcIso(snap2.updatedAtMs)}"`));

  const bundle = {
    scriptTag: '<script type="module" crossorigin src="/assets/index-test.js"></script>',
    preloadTags: ['<link rel="modulepreload" crossorigin href="/assets/zakat-test.js">'],
    styleTag: '<link rel="stylesheet" crossorigin href="/assets/index-test.css">',
    manifestTag: '<link rel="manifest" href="/manifest.webmanifest">',
  };
  for (const route of APP_ROUTE_PAGES) {
    const html = renderAppRoutePage(route, snap, bundle);
    const canonical = `${SITE_ORIGIN}${route.path}`;
    assert.equal((html.match(/<h1\b/gi) ?? []).length, 1);
    assert.ok(html.includes(`<link rel="canonical" href="${canonical}" />`));
    assert.ok(html.includes(`<meta property="og:image" content="${OG_IMAGE_URL}" />`));
    assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image" />'));
    assert.ok(html.includes(`"dateModified":"${formatUtcIso(snap.updatedAtMs)}"`));
    assert.match(html, /452\.12/);
    assert.equal(/SAR[\s\u00a0][\d,.]+\/g[^"]*in SAR/i.test(html), false);
    assert.ok(html.includes(bundle.scriptTag));
    assert.ok(html.includes(bundle.preloadTags[0]));
  }

  const html404 = render404Page();
  assert.equal((html404.match(/<h1\b/gi) ?? []).length, 1);
  assert.match(html404, /<meta name="robots" content="noindex/);
  assert.ok(html404.includes('href="/"'));
  assert.ok(html404.includes('href="/zakat/"'));
  assert.ok(html404.includes('href="/advice/"'));
  assert.ok(html404.includes('href="/alerts/"'));
  assert.ok(html404.includes('href="/ar/"'));

  // Verify 404 script forwards only known app routes and never redirects unknown paths
  const scriptMatch = html404.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch);
  const run404Script = (pathname: string): string | null => {
    let redirected: string | null = null;
    const fn = new Function('location', scriptMatch[1]);
    fn({ pathname, replace: (u: string) => (redirected = u) });
    return redirected;
  };
  assert.equal(run404Script('/zakat'), '/#/zakat');
  assert.equal(run404Script('/ADVICE/'), '/#/advice');
  assert.equal(run404Script('/settings'), '/#/settings');
  assert.equal(run404Script('/unknown-page'), null);
  assert.equal(run404Script('/zakat/extra'), null);
  assert.equal(run404Script('/constructor'), null);
  assert.equal(run404Script('/404.html'), null);
});

test('resolveSnapshot handles live fetch, invalid FX rate, cached outage fallback, stale cache, and fail-closed outage', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'goldalert-snap-'));
  const cacheFile = join(dir, 'last-price.json');
  const t0 = Date.UTC(2026, 11, 8, 5, 7, 0);
  try {
    // 1) Live fetch succeeds and writes cache; invalid FX SAR=0 falls back safely to 3.75
    const liveRes = await resolveSnapshot({
      cacheFile,
      nowMs: t0,
      fetchSpotFn: async () => ({ price: 3760.5, time: t0, source: 'Coinbase (PAXG)' }),
      fetchFxFn: async () => ({ rates: { SAR: 0 }, source: 'broken-fx' }),
    });
    assert.equal(liveRes.fromCache, false);
    assert.equal(liveRes.snapshot.usdPerOz, 3760.5);
    assert.equal(liveRes.snapshot.sarRate, 3.75);

    // 2) Live outage with fresh cached snapshot (<48h) falls back cleanly
    const fallbackRes = await resolveSnapshot({
      cacheFile,
      nowMs: t0 + 3 * 3600 * 1000,
      fetchSpotFn: async () => {
        throw new Error('network down');
      },
      fetchFxFn: async () => {
        throw new Error('fx down');
      },
    });
    assert.equal(fallbackRes.fromCache, true);
    assert.equal(fallbackRes.snapshot.usdPerOz, 3760.5);
    assert.equal(fallbackRes.snapshot.updatedAtMs, t0);

    // 3) Live outage with stale cache (>48h) fails closed instead of publishing old prices forever
    await assert.rejects(
      resolveSnapshot({
        cacheFile,
        nowMs: t0 + MAX_CACHE_AGE_MS + 60_000,
        fetchSpotFn: async () => {
          throw new Error('network down');
        },
        fetchFxFn: async () => {
          throw new Error('fx down');
        },
      }),
      /no valid cached fallback/,
    );

    // 4) Live outage with zero/corrupt cache fails closed
    writeFileSync(cacheFile, JSON.stringify({ usdPerOz: 0, sarRate: 3.75, updatedAtMs: t0, source: 'bad' }), 'utf8');
    await assert.rejects(
      resolveSnapshot({
        cacheFile,
        nowMs: t0,
        fetchSpotFn: async () => {
          throw new Error('network down');
        },
        fetchFxFn: async () => {
          throw new Error('fx down');
        },
      }),
      /no valid cached fallback/,
    );

    // 5) Live outage with no cache file at all fails closed
    await assert.rejects(
      resolveSnapshot({
        cacheFile: join(dir, 'does-not-exist.json'),
        nowMs: t0,
        fetchSpotFn: async () => {
          throw new Error('network down');
        },
        fetchFxFn: async () => {
          throw new Error('fx down');
        },
      }),
      /no valid cached fallback/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('deploy workflow publishes dist to hostinger branch, keeps Pages deploy until cleanup, and uses dispatch/push', () => {
  const yml = readFileSync(resolve(process.cwd(), '.github/workflows/deploy.yml'), 'utf8');
  assert.equal(/\bschedule:/m.test(yml), false);
  assert.match(yml, /workflow_dispatch:/);
  assert.match(yml, /branches:\s*\[main\]/);
  assert.match(yml, /contents:\s*write/);
  assert.match(yml, /pages:\s*write/);
  assert.match(yml, /id-token:\s*write/);
  assert.match(yml, /concurrency:/);
  assert.match(yml, /prerender-price-\$\{\{\s*github\.run_id\s*\}\}-\$\{\{\s*github\.run_attempt\s*\}\}/);
  assert.match(yml, /actions\/upload-artifact@v4[\s\S]*name:\s*site-dist/);
  assert.match(yml, /publish-hostinger:[\s\S]*actions\/download-artifact@v4[\s\S]*git push --force origin hostinger/);
  assert.match(yml, /actions\/configure-pages@v5/);
  assert.match(yml, /actions\/upload-pages-artifact@v3/);
  assert.match(yml, /actions\/deploy-pages@v4/);
  assert.match(yml, /trigger-hostinger-rebuild:[\s\S]*needs:\s*deploy/);
  assert.match(yml, /git commit --allow-empty -m "chore: hourly hostinger rebuild \$\{TS\}"/);
  assert.match(yml, /git push origin feat\/hostinger-deploy/);
  assert.equal(/git push[^\n]*--force[^\n]*feat\/hostinger-deploy/.test(yml), false);
});

test('alerts workflow triggers deploy.yml on schedule or workflow_dispatch with 50-minute throttle and Hostinger PHP scripts exist', () => {
  const alertsYml = readFileSync(resolve(process.cwd(), '.github/workflows/alerts.yml'), 'utf8');
  assert.equal(/\bschedule:/m.test(alertsYml), false);
  assert.match(alertsYml, /workflow_dispatch:/);
  assert.match(alertsYml, /actions:\s*write/);
  assert.match(alertsYml, /id:\s*alerts/);
  assert.match(alertsYml, /github\.event_name\s*==\s*'schedule'\s*\|\|\s*github\.event_name\s*==\s*'workflow_dispatch'/);
  assert.match(alertsYml, /steps\.alerts\.outcome\s*==\s*'success'\s*\|\|\s*steps\.alerts\.outcome\s*==\s*'skipped'/);
  assert.match(alertsYml, /-lt\s+50/);
  assert.match(alertsYml, /gh workflow run deploy\.yml --ref main/);
  assert.match(alertsYml, /APP_URL:\s*https:\/\/goldalert\.live/);

  const deployPhp = readFileSync(resolve(process.cwd(), 'hostinger/dispatch-deploy.php'), 'utf8');
  const alertsPhp = readFileSync(resolve(process.cwd(), 'hostinger/dispatch-alerts.php'), 'utf8');
  assert.match(deployPhp, /\$workflow\s*=\s*'deploy\.yml';/);
  assert.match(alertsPhp, /\$workflow\s*=\s*'alerts\.yml';/);
  assert.match(deployPhp, /\/\.github-dispatch-token/);
  assert.match(alertsPhp, /\/\.github-dispatch-token/);
});
