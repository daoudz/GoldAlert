import { signal, computed, effect, batch } from '@preact/signals';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import type { Candle, Lang, Settings, Spot } from './lib/types.ts';
import { fetchCandles, fetchFx, fetchMarketBundle, fetchSpot } from './lib/data.ts';
import type { Interval } from './lib/data.ts';
import { analyze, buildTodayCandles, resolveTodayRef, utcDayStart } from './lib/analysis.ts';
import { convert, FALLBACK_RATES } from './lib/units.ts';
import { formatMoney } from './lib/format.ts';
import { formatUnitLabel, isRtl, tr } from './lib/i18n.ts';
import type { TranslationKey } from './lib/i18n.ts';

// ------------------------------------------------------------------ settings

const SETTINGS_KEY = 'goldalert.settings.v1';
const CACHE_KEY = 'goldalert.cache.v2';

function guessLang(): Lang {
  const langs = typeof navigator !== 'undefined' ? navigator.languages || [navigator.language] : [];
  for (const raw of langs) {
    const l = (raw || '').toLowerCase();
    if (l.startsWith('ar')) return 'ar';
    if (l.startsWith('fr')) return 'fr';
    if (l.startsWith('ur')) return 'ur';
    if (l.startsWith('en')) return 'en';
  }
  return 'en';
}

function guessCurrency(): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const map: Record<string, string> = {
    'Asia/Riyadh': 'SAR', 'Asia/Dubai': 'AED', 'Asia/Kuwait': 'KWD', 'Asia/Qatar': 'QAR', 'Asia/Bahrain': 'BHD',
    'Asia/Muscat': 'OMR', 'Asia/Amman': 'JOD', 'Africa/Cairo': 'EGP', 'Asia/Baghdad': 'IQD', 'Europe/Istanbul': 'TRY',
    'Africa/Casablanca': 'MAD', 'Africa/Algiers': 'DZD', 'Africa/Tunis': 'TND', 'Asia/Kolkata': 'INR', 'Asia/Calcutta': 'INR',
    'Asia/Karachi': 'PKR', 'Europe/London': 'GBP', 'Asia/Tokyo': 'JPY', 'Asia/Shanghai': 'CNY', 'Europe/Zurich': 'CHF',
  };
  if (map[tz]) return map[tz];
  if (tz.startsWith('Europe/')) return 'EUR';
  return 'USD';
}

export const defaultSettings: Settings = {
  lang: guessLang(),
  currency: guessCurrency(),
  unit: 'gram',
  karat: 24,
  theme: 'dark',
  refreshSec: 30,
  notify: { enabled: false, bigMovePct: 1, signals: true, targets: [] },
  ntfyTopic: '',
};

function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return { ...defaultSettings, ...s, notify: { ...defaultSettings.notify, ...(s.notify ?? {}) } };
  } catch {
    return defaultSettings;
  }
}

export const settings = signal<Settings>(loadSettings());

effect(() => {
  const s = settings.value;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  idbSet('settings', s).catch(() => {});
  document.documentElement.dataset.theme = s.theme;
  document.documentElement.lang = s.lang;
  document.documentElement.dir = isRtl(s.lang) ? 'rtl' : 'ltr';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', s.theme === 'dark' ? '#0b0e11' : '#f5f5f7');
});

export function updateSettings(patch: Partial<Settings>) {
  settings.value = { ...settings.value, ...patch };
}
export function updateNotify(patch: Partial<Settings['notify']>) {
  settings.value = { ...settings.value, notify: { ...settings.value.notify, ...patch } };
}
export function t(key: TranslationKey, vars?: Record<string, string | number>): string {
  return tr(settings.value.lang, key, vars);
}

// ------------------------------------------------------------------ market data

interface Cached {
  spot: Spot | null;
  daily: Candle[];
  hourly: Candle[];
  month4h: Candle[];
  rates: Record<string, number>;
  source?: string;
  fxSource?: string;
}
function loadCache(): Partial<Cached> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
  } catch {
    return {};
  }
}
const cached = loadCache();

export const spot = signal<Spot | null>(cached.spot ?? null);
export const prevSpot = signal<number | null>(null);
export const dailyRaw = signal<Candle[]>(cached.daily ?? []);
export const hourlyRaw = signal<Candle[]>(cached.hourly ?? []);
export const month4hRaw = signal<Candle[]>(cached.month4h ?? []);
export const rates = signal<Record<string, number>>({ ...FALLBACK_RATES, ...(cached.rates ?? {}) });
export const sources = signal<{ spot?: string; candles?: string; fx?: string }>({
  spot: cached.source ?? cached.spot?.source,
  candles: cached.source,
  fx: cached.fxSource,
});
export const status = signal<{ loading: boolean; error?: string; lastOk?: number }>({ loading: true });

export const rate = computed(() => rates.value[settings.value.currency] ?? 1);
export const daily = computed(() => dailyRaw.value);
export const hourly = computed(() => hourlyRaw.value);
export const month4h = computed(() => month4hRaw.value);

/** Convert USD/oz into the user's display currency/unit/karat */
export function toDisplay(usdOz: number, karat = settings.value.karat, unit = settings.value.unit): number {
  return convert(usdOz, rate.value, unit, karat);
}
export function money(value: number, compact = false): string {
  return formatMoney(value, settings.value.currency, compact, settings.value.lang);
}
export function unitLabel(): string {
  const st = settings.value;
  return formatUnitLabel(st.karat, st.unit, st.currency, st.lang);
}

/** Close-to-close percentage return for a candle series (with live price from the same source). */
export function seriesChange(candles: Candle[], livePrice?: number | null): number | null {
  if (candles.length < 2) return null;
  const first = candles[0].close;
  const end = livePrice && isFinite(livePrice) && livePrice > 0 ? livePrice : candles[candles.length - 1].close;
  if (!first || first <= 0) return null;
  return end / first - 1;
}

export const analysis = computed(() => {
  const s = spot.value;
  const d = daily.value;
  if (!s || d.length < 60) return null;
  const st = settings.value;
  const r = rate.value;
  return analyze({
    daily: d,
    hourly: hourly.value,
    price: s.price,
    now: s.time,
    priceSource: sources.value.spot ?? s.source,
    candleSource: sources.value.candles,
    fmt: (x) => formatMoney(convert(x, r, st.unit, st.karat), st.currency, false, st.lang),
    lang: st.lang,
  });
});

/** Shared performance returns used by BOTH Home and Chart so numbers always agree. */
export const performance = computed(() => {
  const a = analysis.value;
  const s = spot.value;
  const sameFeed = !sources.value.spot || !sources.value.candles || sources.value.spot === sources.value.candles;
  const liveP = sameFeed ? s?.price : null;
  const d = daily.value;
  const h = hourly.value;
  const m = month4h.value;
  return {
    change1d: a?.stats.change1d ?? null,
    change1w: h.length >= 169 ? seriesChange(h.slice(-169), liveP) : (a?.stats.change7d ?? null),
    change1m: m.length >= 2 ? seriesChange(m, liveP) : (a?.stats.change30d ?? null),
    change1y: d.length >= 366 ? seriesChange(d.slice(-366), liveP) : null,
  };
});

/** Market is closed roughly Fri 21:00 UTC -> Sun 22:00 UTC (spot gold reference; PAXG trades 24/7) */
export function marketOpen(now = new Date()): boolean {
  const d = now.getUTCDay();
  const h = now.getUTCHours();
  if (d === 6) return false;
  if (d === 5 && h >= 21) return false;
  if (d === 0 && h < 22) return false;
  return true;
}

function saveCache() {
  const c: Cached = {
    spot: spot.value,
    daily: dailyRaw.value,
    hourly: hourlyRaw.value,
    month4h: month4hRaw.value,
    rates: rates.value,
    source: sources.value.candles,
    fxSource: sources.value.fx,
  };
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(c));
  } catch {
    /* quota */
  }
  // context for background checks in the service worker (includes source + candleClose + UTC dayStart to prevent source mixing or stale day rollover)
  const d = daily.value;
  const ref = resolveTodayRef(d, spot.value?.time ?? Date.now());
  idbSet('ctx', {
    prevClose: ref?.prevClose ?? 0,
    candleClose: ref?.candleClose ?? 0,
    dayStart: ref?.dayStart ?? 0,
    candleSource: sources.value.candles,
    rates: rates.value,
    time: Date.now(),
  }).catch(() => {});
}

// chart ranges (fetched on demand from the active source, cached for 2 minutes)
export type Range = '1D' | '1W' | '1M' | '3M' | '1Y' | 'ALL';
export const RANGES: Record<Range, { interval: Interval; limit: number; labelKey: TranslationKey }> = {
  '1D': { interval: '15m', limit: 96, labelKey: 'range.1D' },
  '1W': { interval: '1h', limit: 169, labelKey: 'range.1W' },
  '1M': { interval: '4h', limit: 181, labelKey: 'range.1M' },
  '3M': { interval: '1d', limit: 92, labelKey: 'range.3M' },
  '1Y': { interval: '1d', limit: 366, labelKey: 'range.1Y' },
  ALL: { interval: '1d', limit: 1000, labelKey: 'range.ALL' },
};
const rangeCache = new Map<Range, { t: number; source?: string; candles: Candle[] }>();

export async function refreshSpot() {
  const activeSource = sources.value.candles;
  if (!activeSource) return refreshCandles();
  try {
    const s = await fetchSpot(activeSource);
    if (s.source !== activeSource) {
      // Preferred source failed; switch both spot and candles together so feeds never mix.
      return await refreshCandles(s.source);
    }
    batch(() => {
      if (spot.value) prevSpot.value = spot.value.price;
      spot.value = s;
      sources.value = { ...sources.value, spot: s.source };
      status.value = { loading: false, lastOk: Date.now() };
    });
    saveCache();
  } catch (e) {
    status.value = { ...status.value, loading: false, error: (e as Error).message };
  }
}

export async function refreshCandles(preferredSource?: string) {
  try {
    const bundle = await fetchMarketBundle(800, 730, preferredSource ?? sources.value.candles);
    rangeCache.clear();
    batch(() => {
      if (spot.value) prevSpot.value = spot.value.price;
      spot.value = bundle.spot;
      dailyRaw.value = bundle.daily;
      hourlyRaw.value = bundle.hourly;
      month4hRaw.value = bundle.month4h;
      sources.value = { ...sources.value, spot: bundle.source, candles: bundle.source };
      status.value = { loading: false, lastOk: Date.now() };
    });
    saveCache();
  } catch (e) {
    status.value = { ...status.value, loading: false, error: (e as Error).message };
  }
}

export async function refreshFx() {
  try {
    const f = await fetchFx();
    rates.value = { ...FALLBACK_RATES, ...f.rates };
    sources.value = { ...sources.value, fx: f.source };
    saveCache();
  } catch {
    /* keep fallback */
  }
}

export async function loadRange(r: Range): Promise<Candle[]> {
  const activeSource = sources.value.candles;
  const { interval, limit } = RANGES[r];

  if (interval === '1d' && dailyRaw.value.length > 2) {
    return dailyRaw.value.slice(-limit);
  }
  if (r === '1W' && hourlyRaw.value.length >= limit) {
    return hourlyRaw.value.slice(-limit);
  }
  if (r === '1M' && month4hRaw.value.length >= 2) {
    return month4hRaw.value;
  }

  const c = rangeCache.get(r);
  const now = Date.now();
  const cacheValid =
    c && c.source === activeSource && now - c.t < 120_000 && (r !== '1D' || utcDayStart(c.t) === utcDayStart(now));
  if (cacheValid) return c.candles;

  const fetched = await fetchCandles(interval, limit, activeSource);
  if (activeSource && fetched.source !== activeSource) {
    // Active source was unreachable; keep everything on the newly working source.
    await refreshCandles(fetched.source);
  }
  let candles = fetched.candles;
  // For 1D ("Today"), anchor to yesterday's daily close from the same source so Home "Today" and Chart "1D" agree.
  if (r === '1D' && dailyRaw.value.length >= 1) {
    const sameFeed = !sources.value.spot || !sources.value.candles || sources.value.spot === sources.value.candles;
    const liveP = sameFeed ? spot.value?.price : null;
    candles = buildTodayCandles(candles, dailyRaw.value, liveP, spot.value?.time ?? now);
  }
  rangeCache.set(r, { t: now, source: sources.value.candles, candles });
  return candles;
}

// ------------------------------------------------------------------ lifecycle

let spotTimer: ReturnType<typeof setInterval> | undefined;

export function start() {
  refreshFx();
  refreshCandles();
  effect(() => {
    const sec = settings.value.refreshSec;
    clearInterval(spotTimer);
    spotTimer = setInterval(() => {
      if (document.visibilityState === 'visible') refreshSpot();
    }, sec * 1000);
  });
  setInterval(() => document.visibilityState === 'visible' && refreshCandles(), 10 * 60_000);
  setInterval(refreshFx, 6 * 3600_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - (spot.value?.time ?? 0) > 20_000) refreshCandles();
  });
}

// ------------------------------------------------------------------ install prompt

export const installEvent = signal<any>(null);
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent.value = e;
});

export { idbGet, idbSet };
