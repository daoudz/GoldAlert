/**
 * Client-side live price hydration for prerendered Arabic Saudi SEO pages.
 * Uses the same PAXG-USD spot & FX feeds as the main GoldAlert app.
 */
import { fetchFx, fetchSpot } from './lib/data.ts';
import { formatMoney, timeAgo } from './lib/format.ts';
import type { Karat, Unit } from './lib/types.ts';
import { convert, FALLBACK_RATES, SHOP_VAT_RATE } from './lib/units.ts';
import { NISAB_GRAMS } from './lib/zakat.ts';

try {
  const raw = localStorage.getItem('goldalert.settings.v1');
  if (raw) {
    const parsed = JSON.parse(raw);
    if (parsed?.theme === 'light' || parsed?.theme === 'dark') {
      document.documentElement.dataset.theme = parsed.theme;
    }
  }
} catch {
  /* ignore storage read errors */
}

let cachedSarRate = FALLBACK_RATES.SAR;

async function hydratePrices() {
  try {
    const [spot, fx] = await Promise.all([
      fetchSpot('Coinbase (PAXG)'),
      fetchFx().catch(() => ({ rates: { SAR: cachedSarRate }, source: 'fallback' })),
    ]);
    const sarRate = fx.rates.SAR ?? cachedSarRate;
    if (Number.isFinite(sarRate) && sarRate > 0) {
      cachedSarRate = sarRate;
    }

    document.querySelectorAll<HTMLElement>('[data-gold-karat]').forEach((el) => {
      const karat = Number(el.dataset.goldKarat) as Karat;
      const unit = (el.dataset.goldUnit || 'gram') as Unit;
      const mult = Number(el.dataset.goldMult || '1');
      const vat = el.dataset.goldVat === '1';
      if (!Number.isFinite(karat) || !Number.isFinite(mult)) return;
      const base = convert(spot.price, cachedSarRate, unit, karat) * mult;
      const value = vat ? base * (1 + SHOP_VAT_RATE) : base;
      el.textContent = formatMoney(value, 'SAR', false, 'ar');
    });

    const nisabEl = document.querySelector<HTMLElement>('[data-gold-nisab]');
    if (nisabEl) {
      const nisabSar = convert(spot.price, cachedSarRate, 'gram', 24) * NISAB_GRAMS;
      nisabEl.textContent = formatMoney(nisabSar, 'SAR', false, 'ar');
    }

    const updatedEl = document.querySelector<HTMLElement>('[data-gold-updated]');
    if (updatedEl) {
      updatedEl.textContent = `تحديث ${timeAgo(spot.time, Date.now(), 'ar')}`;
    }

    const sourceEl = document.querySelector<HTMLElement>('[data-gold-source]');
    if (sourceEl) {
      sourceEl.textContent = spot.source;
    }

    const utcEl = document.querySelector<HTMLTimeElement>('[data-gold-updated-utc]');
    if (utcEl) {
      const iso = new Date(spot.time).toISOString().replace(/\.\d{3}Z$/, 'Z');
      utcEl.setAttribute('datetime', iso);
      utcEl.textContent = `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
    }
  } catch {
    /* keep prerendered build-time snapshot when offline */
  }
}

hydratePrices();
setInterval(() => {
  if (document.visibilityState === 'visible') {
    hydratePrices();
  }
}, 30_000);
