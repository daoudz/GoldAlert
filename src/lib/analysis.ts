/**
 * Technical analysis + simple forecasting, turned into plain-language advice.
 * Pure functions only (no DOM / npm imports) so the same logic runs in the app,
 * the service worker, the backtest and the GitHub Actions alert job.
 */
import type { Action, Candle, Lang } from './types.ts';
import { ACTION_I18N, DOWNTREND_BOUNCE_I18N, DOWNTREND_SELL_I18N } from './i18n.ts';

type Num = number | null;

// ---------------------------------------------------------------- indicators

export function sma(v: number[], p: number): Num[] {
  const out: Num[] = new Array(v.length).fill(null);
  let s = 0;
  for (let i = 0; i < v.length; i++) {
    s += v[i];
    if (i >= p) s -= v[i - p];
    if (i >= p - 1) out[i] = s / p;
  }
  return out;
}

export function ema(v: number[], p: number): Num[] {
  const out: Num[] = new Array(v.length).fill(null);
  if (v.length < p) return out;
  const k = 2 / (p + 1);
  let prev = 0;
  for (let i = 0; i < p; i++) prev += v[i];
  prev /= p;
  out[p - 1] = prev;
  for (let i = p; i < v.length; i++) {
    prev = v[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder's RSI */
export function rsi(v: number[], p = 14): Num[] {
  const out: Num[] = new Array(v.length).fill(null);
  if (v.length <= p) return out;
  let g = 0;
  let l = 0;
  for (let i = 1; i <= p; i++) {
    const d = v[i] - v[i - 1];
    if (d > 0) g += d;
    else l -= d;
  }
  g /= p;
  l /= p;
  out[p] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = p + 1; i < v.length; i++) {
    const d = v[i] - v[i - 1];
    g = (g * (p - 1) + Math.max(d, 0)) / p;
    l = (l * (p - 1) + Math.max(-d, 0)) / p;
    out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return out;
}

export function macd(v: number[], fast = 12, slow = 26, sig = 9) {
  const ef = ema(v, fast);
  const es = ema(v, slow);
  const line: Num[] = v.map((_, i) => (ef[i] != null && es[i] != null ? ef[i]! - es[i]! : null));
  const signal: Num[] = new Array(v.length).fill(null);
  const first = line.findIndex((x) => x != null);
  if (first >= 0) {
    ema(line.slice(first) as number[], sig).forEach((x, j) => (signal[first + j] = x));
  }
  const hist: Num[] = line.map((x, i) => (x != null && signal[i] != null ? x - signal[i]! : null));
  return { line, signal, hist };
}

export function bollinger(v: number[], p = 20, mult = 2) {
  const mid = sma(v, p);
  const upper: Num[] = new Array(v.length).fill(null);
  const lower: Num[] = new Array(v.length).fill(null);
  for (let i = p - 1; i < v.length; i++) {
    const m = mid[i]!;
    let s = 0;
    for (let j = i - p + 1; j <= i; j++) s += (v[j] - m) ** 2;
    const sd = Math.sqrt(s / p);
    upper[i] = m + mult * sd;
    lower[i] = m - mult * sd;
  }
  return { mid, upper, lower };
}

/** Average True Range (last value) */
export function atr(c: Candle[], p = 14): number {
  if (c.length < 2) return 0;
  const tr: number[] = [];
  for (let i = 1; i < c.length; i++) {
    const pc = c[i - 1].close;
    tr.push(Math.max(c[i].high - c[i].low, Math.abs(c[i].high - pc), Math.abs(c[i].low - pc)));
  }
  let a = tr.slice(0, p).reduce((s, x) => s + x, 0) / Math.min(p, tr.length);
  for (let i = p; i < tr.length; i++) a = (a * (p - 1) + tr[i]) / p;
  return a;
}

/** Standard deviation of daily log returns over the last n values */
export function volatility(v: number[], n = 60): number {
  const r: number[] = [];
  for (let i = Math.max(1, v.length - n); i < v.length; i++) r.push(Math.log(v[i] / v[i - 1]));
  if (r.length < 2) return 0.01;
  const m = r.reduce((s, x) => s + x, 0) / r.length;
  return Math.sqrt(r.reduce((s, x) => s + (x - m) ** 2, 0) / (r.length - 1));
}

const last = <T,>(a: T[]): T => a[a.length - 1];
const clamp = (x: number, lo = -1, hi = 1) => Math.min(hi, Math.max(lo, x));

// ---------------------------------------------------------------- forecast

export interface ForecastPoint {
  time: number;
  value: number;
  lo: number;
  hi: number;
}

/**
 * Holt's linear exponential smoothing with a damped trend, fitted on log prices by grid search.
 * Returns an ~80% prediction band. Deliberately simple and transparent.
 */
export function holtForecast(closes: number[], lastTime: number, horizon = 7, stepSec = 86400): ForecastPoint[] {
  const x = closes.slice(-250).map(Math.log);
  const n = x.length;
  if (n < 10) return [];
  const run = (a: number, b: number, phi: number) => {
    let l = x[0];
    let t = x[1] - x[0];
    let sse = 0;
    let cnt = 0;
    for (let i = 1; i < n; i++) {
      const f = l + phi * t;
      const e = x[i] - f;
      if (i > 5) {
        sse += e * e;
        cnt++;
      }
      const nl = a * x[i] + (1 - a) * (l + phi * t);
      t = b * (nl - l) + (1 - b) * phi * t;
      l = nl;
    }
    return { sse, l, t, sigma: Math.sqrt(sse / Math.max(1, cnt)) };
  };
  let best = { sse: Infinity, a: 0.5, b: 0.1, phi: 0.9 };
  for (let a = 0.1; a <= 0.91; a += 0.1)
    for (const b of [0.01, 0.05, 0.1, 0.2, 0.3])
      for (const phi of [0.8, 0.9, 0.95, 0.98]) {
        const r = run(a, b, phi);
        if (r.sse < best.sse) best = { sse: r.sse, a, b, phi };
      }
  const fit = run(best.a, best.b, best.phi);
  const z = 1.2816; // 80% band
  const out: ForecastPoint[] = [];
  let damp = 0;
  for (let h = 1; h <= horizon; h++) {
    damp += best.phi ** h;
    const mu = fit.l + damp * fit.t;
    const sd = fit.sigma * Math.sqrt(h);
    out.push({ time: lastTime + h * stepSec, value: Math.exp(mu), lo: Math.exp(mu - z * sd), hi: Math.exp(mu + z * sd) });
  }
  return out;
}

// ---------------------------------------------------------------- seasonality ("best time")

export interface PatternBucket {
  key: number;
  /** average deviation from the surrounding average, as a fraction */
  avg: number;
  n: number;
}

/** At least 12 weeks (2016 hourly bars) required before showing hourly patterns. */
export const MIN_HOURLY_CANDLES = 12 * 7 * 24;

function centeredPattern(c: Candle[], half: number, keyOf: (t: number) => number, buckets: number): PatternBucket[] {
  const v = c.map((k) => k.close);
  const sum = new Array(buckets).fill(0);
  const cnt = new Array(buckets).fill(0);
  for (let i = half; i < v.length - half; i++) {
    let s = 0;
    for (let j = i - half; j <= i + half; j++) s += v[j];
    const dev = v[i] / (s / (2 * half + 1)) - 1;
    const k = keyOf(c[i].time);
    sum[k] += dev;
    cnt[k]++;
  }
  return sum.map((s, k) => ({ key: k, avg: cnt[k] ? s / cnt[k] : 0, n: cnt[k] }));
}

/** Which weekday was cheapest relative to its surrounding week (UTC days, last ~year). */
export function weekdayPattern(daily: Candle[]): PatternBucket[] {
  return centeredPattern(daily.slice(-400), 3, (t) => new Date(t * 1000).getUTCDay(), 7);
}

/** Which hour of the day (UTC — same timezone as weekdayPattern) was cheapest relative to the surrounding 24h. */
export function hourPattern(hourly: Candle[]): PatternBucket[] {
  return centeredPattern(hourly, 12, (t) => new Date(t * 1000).getUTCHours(), 24);
}

// ---------------------------------------------------------------- advice

export type ConfidenceLevel = 'low' | 'medium' | 'high';

export interface Factor {
  id: string;
  title: string;
  detail: string;
  /** -1 (favours selling / waiting) .. +1 (favours buying) */
  score: number;
  weight: number;
}

export interface Analysis {
  score: number;
  action: Action;
  headline: string;
  summary: string;
  confidence: number;
  confidenceLevel: ConfidenceLevel;
  factors: Factor[];
  forecast: ForecastPoint[];
  forecastChange: number;
  forecastFlat: boolean;
  targets: {
    buyBelow: number;
    sellAbove: number;
    buyReached: boolean;
    sellReached: boolean;
    support: number;
    resistance: number;
  };
  stats: {
    price: number;
    prevClose: number;
    change1d: number;
    change7d: number;
    change30d: number;
    change1y: number | null;
    rsi: number;
    sma20: number;
    sma50: number;
    sma200: number | null;
    vol: number;
    high52: number;
    low52: number;
    dayHigh: number;
    dayLow: number;
  };
  best: {
    weekdays: PatternBucket[];
    cheapestDay: number;
    hours: PatternBucket[];
    cheapestHour: number | null;
    forecastLowIndex: number;
  };
}

export const ACTION_TEXT: Record<Action, { headline: string; summary: string }> = ACTION_I18N.en;

export function actionGroup(a: Action): 'buy' | 'hold' | 'sell' {
  return a === 'strong-buy' || a === 'buy' ? 'buy' : a === 'hold' ? 'hold' : 'sell';
}

function actionFor(score: number): Action {
  if (score >= 45) return 'strong-buy';
  if (score >= 15) return 'buy';
  if (score > -15) return 'hold';
  if (score > -45) return 'sell';
  return 'strong-sell';
}

export const DAY_SEC = 86400;

/** Start of the UTC day (Unix seconds, 00:00:00 UTC) for a millisecond timestamp. */
export function utcDayStart(ms: number): number {
  return Math.floor(ms / 86_400_000) * DAY_SEC;
}

export interface TodayRef {
  /** UTC day start (Unix seconds) of the current day */
  dayStart: number;
  /** true when daily[daily.length - 1] is already the current UTC day's candle */
  hasTodayCandle: boolean;
  /** baseline price for "Today" change: previous daily close (or current UTC day open if only 1 candle) */
  prevClose: number;
  /** latest candle close from the daily series */
  candleClose: number;
}

/**
 * Resolves the UTC day start and baseline price (previous daily close, or current UTC day open
 * if only 1 candle exists) for computing "Today" change against the live price.
 *
 * - If `now` is in a newer UTC day than `daily[n - 1]`, `daily[n - 1]` is yesterday's completed
 *   candle, so `prevClose` is `daily[n - 1].close` (never `daily[n - 2].close`).
 * - If `daily[n - 1]` is already today's UTC candle (or `now` is omitted for historical replay),
 *   `prevClose` is `daily[n - 2].close` (falling back to `daily[n - 1].open`).
 */
export function resolveTodayRef(daily: Candle[], now?: number): TodayRef | null {
  if (!daily.length) return null;
  const targetDayStart = now != null && isFinite(now) ? utcDayStart(now) : null;
  // Drop any phantom future daily candles (e.g. from inclusive end-date API queries).
  let endIdx = daily.length - 1;
  if (targetDayStart != null) {
    while (endIdx > 0 && Math.floor(daily[endIdx].time / DAY_SEC) * DAY_SEC > targetDayStart) {
      endIdx--;
    }
  }
  const lastBar = daily[endIdx];
  const lastDayStart = Math.floor(lastBar.time / DAY_SEC) * DAY_SEC;
  const effectiveTarget = targetDayStart ?? lastDayStart;
  if (effectiveTarget > lastDayStart) {
    return {
      dayStart: effectiveTarget,
      hasTodayCandle: false,
      prevClose: lastBar.close,
      candleClose: lastBar.close,
    };
  }
  const prevBar = endIdx >= 1 ? daily[endIdx - 1] : null;
  const prevDayStart = prevBar ? Math.floor(prevBar.time / DAY_SEC) * DAY_SEC : null;
  const isConsecutivePrevDay = prevDayStart != null && lastDayStart - prevDayStart === DAY_SEC;
  return {
    dayStart: lastDayStart,
    hasTodayCandle: true,
    prevClose: isConsecutivePrevDay ? prevBar!.close : lastBar.open,
    candleClose: lastBar.close,
  };
}

/**
 * Builds the 1D ("Today") intraday candle series anchored at the previous daily close
 * (or current UTC day open if daily history has a gap) at UTC 00:00 - 15m so Chart "1D"
 * and Home "Today" compute the exact same change, including immediately after UTC midnight
 * before or after the new daily candle arrives.
 */
export function buildTodayCandles(
  intraday: Candle[],
  daily: Candle[],
  livePrice?: number | null,
  now?: number,
): Candle[] {
  const ref = resolveTodayRef(daily, now);
  if (!ref) return intraday;
  const todayCandles = intraday.filter((k) => k.time >= ref.dayStart);
  const lastDayStart = Math.floor(daily[daily.length - 1].time / DAY_SEC) * DAY_SEC;
  const isStaleDaily = !ref.hasTodayCandle && ref.dayStart - lastDayStart > DAY_SEC;
  const baseline = isStaleDaily && todayCandles.length ? todayCandles[0].open : ref.prevClose;
  const anchor: Candle = {
    time: ref.dayStart - 900,
    open: baseline,
    high: baseline,
    low: baseline,
    close: baseline,
  };
  if (todayCandles.length >= 1) {
    return [anchor, ...todayCandles];
  }
  const p = livePrice && isFinite(livePrice) && livePrice > 0 ? livePrice : baseline;
  return [
    anchor,
    {
      time: ref.dayStart,
      open: baseline,
      high: Math.max(baseline, p),
      low: Math.min(baseline, p),
      close: p,
    },
  ];
}

export interface AnalyzeInput {
  daily: Candle[];
  hourly?: Candle[];
  /** live USD/oz price */
  price: number;
  /** optional ms timestamp for the live price (defaults to treating daily[n-1] as the current day) */
  now?: number;
  /** optional source name for `price`; if different from `candleSource`, last candle close is NOT overwritten */
  priceSource?: string;
  /** optional source name for `daily` candles */
  candleSource?: string;
  /** formats a USD/oz value for display in explanations */
  fmt?: (usdPerOz: number) => string;
  lang?: Lang;
}

export function analyze({
  daily,
  hourly = [],
  price,
  now,
  priceSource,
  candleSource,
  fmt = (x) => `$${x.toFixed(2)}/oz`,
  lang = 'en',
}: AnalyzeInput): Analysis | null {
  const baseDaily =
    now != null && isFinite(now)
      ? daily.filter((c) => Math.floor(c.time / DAY_SEC) * DAY_SEC <= utcDayStart(now))
      : daily;
  if (baseDaily.length < 60) return null;
  const ref = resolveTodayRef(baseDaily, now)!;
  // Never overwrite the last daily close with a quote from a different feed.
  const sameFeed = !priceSource || !candleSource || priceSource === candleSource;
  const hasLivePrice = sameFeed && isFinite(price) && price > 0;

  let effectiveDaily = baseDaily;
  let effectivePrice: number;
  let prevClose = ref.prevClose;
  if (ref.hasTodayCandle) {
    effectivePrice = hasLivePrice ? price : baseDaily[baseDaily.length - 1].close;
  } else if (hasLivePrice) {
    effectivePrice = price;
    const todayHourly = hourly.filter((c) => c.time >= ref.dayStart);
    const lastDayStart = Math.floor(baseDaily[baseDaily.length - 1].time / DAY_SEC) * DAY_SEC;
    const isStaleDaily = ref.dayStart - lastDayStart > DAY_SEC;
    const open = todayHourly.length ? todayHourly[0].open : ref.prevClose;
    if (isStaleDaily && todayHourly.length) prevClose = open;
    const high = Math.max(open, effectivePrice, ...todayHourly.map((c) => c.high));
    const low = Math.min(open, effectivePrice, ...todayHourly.map((c) => c.low));
    effectiveDaily = [...baseDaily, { time: ref.dayStart, open, high, low, close: effectivePrice }];
  } else {
    effectivePrice = baseDaily[baseDaily.length - 1].close;
  }

  const closes = effectiveDaily.map((c) => c.close);
  const n = closes.length;
  closes[n - 1] = effectivePrice;
  const today = effectiveDaily[n - 1];

  const s20 = last(sma(closes, 20))!;
  const s50 = last(sma(closes, 50))!;
  const s200 = n >= 200 ? last(sma(closes, 200)) : null;
  const longAvg = s200 ?? last(sma(closes, Math.min(100, n)))!;
  const r = last(rsi(closes))!;
  const m = macd(closes);
  const bb = bollinger(closes);
  const up = last(bb.upper)!;
  const lo = last(bb.lower)!;
  const vol = volatility(closes);
  const a = atr(effectiveDaily.slice(-60));
  let forecast = holtForecast(closes, today.time);
  const rawFEnd = forecast.length ? last(forecast).value : effectivePrice;
  let forecastChange = rawFEnd / effectivePrice - 1;
  let forecastFlat = Math.abs(forecastChange) < vol;
  const year = closes.slice(-365);

  const aboveSma50 = effectivePrice > s50;
  const stretch50 = effectivePrice / s50 - 1;
  const regime = clamp((s50 / longAvg - 1) * 20);
  const medTrend = clamp(stretch50 * 18);
  const trendDown = regime < -0.25;

  const factors: Factor[] = [];

  // 1. Long-term & medium-term trend (weight 0.35)
  {
    const s = stretch50 > 0.10 ? -0.4 : clamp(0.55 * regime + 0.45 * medTrend);
    const days = s200 ? 200 : 100;
    const f50 = fmt(s50);
    const fLong = fmt(longAvg);
    let title: string;
    let detail: string;
    if (stretch50 > 0.10) {
      const pct50 = (stretch50 * 100).toFixed(1);
      if (lang === 'ar') {
        title = 'السعر ممتد كثيراً فوق متوسط 50 يوماً';
        detail = `السعر أعلى بنسبة ${pct50}% من متوسط 50 يوماً (${f50}). بعد قفزات سريعة كهذه غالباً ما يهدأ السعر.`;
      } else if (lang === 'fr') {
        title = 'Cours très étiré au-dessus de la moy. 50 j';
        detail = `Le prix dépasse de ${pct50} % sa moyenne à 50 jours (${f50}). Après une telle envolée, une consolidation suit souvent.`;
      } else if (lang === 'ur') {
        title = 'قیمت 50 دن کی اوسط سے کافی اوپر نکل چکی ہے';
        detail = `قیمت اپنی 50 دن کی اوسط (${f50}) سے ${pct50}% اوپر ہے۔ اتنی تیز اڑان کے بعد اکثر ٹھہراؤ آتا ہے۔`;
      } else {
        title = 'Price is stretched far above the 50-day trend';
        detail = `Price is ${pct50}% above its 50-day average (${f50}). After surges this steep, gold often consolidates.`;
      }
    } else if (lang === 'ar') {
      title = regime > 0.25 ? 'الاتجاه طويل الأمد صاعد' : regime < -0.25 ? 'الاتجاه طويل الأمد هابط' : 'الاتجاه طويل الأمد مستقر';
      detail =
        regime > 0.25
          ? `متوسط 50 يوماً (${f50}) أعلى من متوسط ${days} يوم (${fLong}). الاتجاه الصاعد يدعم الشراء والاحتفاظ.`
          : regime < -0.25
            ? `متوسط 50 يوماً (${f50}) أقل من متوسط ${days} يوم (${fLong}). الأسعار في مسار هابط، لذا يُنصح بالانتظار.`
            : `متوسط 50 يوماً ومتوسط ${days} يوم متقاربان — لا يوجد اتجاه قوي طويل الأمد.`;
    } else if (lang === 'fr') {
      title = regime > 0.25 ? 'La tendance de fond est HAUSSIÈRE' : regime < -0.25 ? 'La tendance de fond est BAISSIÈRE' : 'La tendance de fond est stable';
      detail =
        regime > 0.25
          ? `La moyenne à 50 jours (${f50}) est au-dessus de la moyenne à ${days} jours (${fLong}). L'or progresse, ce qui favorise l'achat.`
          : regime < -0.25
            ? `La moyenne à 50 jours (${f50}) est sous la moyenne à ${days} jours (${fLong}). Les cours glissent, attendre reste plus prudent.`
            : `Les moyennes à 50 et ${days} jours sont proches — pas de direction forte à long terme.`;
    } else if (lang === 'ur') {
      title = regime > 0.25 ? 'طویل مدتی رجحان اوپر کی طرف ہے' : regime < -0.25 ? 'طویل مدتی رجحان نیچے کی طرف ہے' : 'طویل مدتی رجحان مستحکم ہے';
      detail =
        regime > 0.25
          ? `50 دن کی اوسط (${f50}) ${days} دن کی اوسط (${fLong}) سے اوپر ہے۔ سونا بڑھتے رجحان میں ہے جو خریداری کے حق میں ہے۔`
          : regime < -0.25
            ? `50 دن کی اوسط (${f50}) ${days} دن کی اوسط (${fLong}) سے نیچے ہے۔ قیمتیں دباؤ میں ہیں، انتظار کرنا بہتر ہے۔`
            : `50 دن اور ${days} دن کی اوسط قریب ہیں — کوئی مضبوط طویل مدتی سمت نہیں۔`;
    } else {
      const longName = `${days}-day`;
      title = regime > 0.25 ? 'Long-term trend is UP' : regime < -0.25 ? 'Long-term trend is DOWN' : 'Long-term trend is flat';
      detail =
        regime > 0.25
          ? `The 50-day average (${f50}) is above the ${longName} average (${fLong}). Gold has been rising for months, which tends to favour buying.`
          : regime < -0.25
            ? `The 50-day average (${f50}) is below the ${longName} average (${fLong}). Prices have been sliding, so buyers may get better prices by waiting.`
            : `The 50-day and ${longName} averages are close together — no strong long-term direction.`;
    }
    factors.push({ id: 'trend', weight: 0.35, score: s, title, detail });
  }

  // 2. Price position vs. 20-day & 50-day averages (weight 0.25)
  // Never call price expensive unless effectivePrice > s50.
  {
    const pb = (effectivePrice - lo) / (up - lo || 1);
    let s: number;
    if (stretch50 > 0.09) {
      s = -clamp((stretch50 - 0.05) * 18, 0, 1);
    } else if (regime >= 0) {
      s = pb < 0.45 ? clamp((0.55 - pb) * 2.2, 0, 1) : 0.15;
    } else {
      if (aboveSma50 && pb > 0.75) s = -clamp((pb - 0.5) * 2, 0, 1);
      else if (effectivePrice > s20) s = 0;
      else if (r < 33) s = 0.25;
      else s = -clamp((0.65 - pb) * 1.5, 0, 1);
    }

    const dev = effectivePrice / s20 - 1;
    const pct = Math.abs(dev * 100).toFixed(1);
    const f20 = fmt(s20);
    const f50 = fmt(s50);
    const isExpensive = aboveSma50 && (stretch50 > 0.09 || (regime < 0 && pb > 0.75));
    const isCheapDip = pb < 0.3 && regime >= 0;
    const isBounceBelow50 = !aboveSma50 && effectivePrice > s20;

    let title: string;
    let detail: string;
    if (lang === 'ar') {
      if (isExpensive) {
        title = 'السعر أغلى من المعتاد';
        detail = `سعر اليوم أعلى من متوسط 50 يوماً (${f50}) وبنسبة ${pct}% فوق متوسط 20 يوماً. غالباً ما تتراجع الأسعار بعد هذا الارتفاع.`;
      } else if (isCheapDip) {
        title = 'تراجع سعري مناسب للشراء';
        detail = `سعر اليوم أقل بنسبة ${pct}% من متوسط 20 يوماً (${f20}) ضمن اتجاه صاعد — فرصة شراء نموذجية عند التراجع.`;
      } else if (isBounceBelow50) {
        title = 'فوق متوسط 20 يوماً ودون متوسط 50 يوماً';
        detail = `ارتفع السعر بنسبة ${pct}% فوق متوسط 20 يوماً (${f20}) لكنه لا يزال أقل من متوسط 50 يوماً (${f50}) — ارتداد قصير وليس سعراً مرتفعاً.`;
      } else if (regime < 0 && effectivePrice <= s20) {
        title = 'السعر دون متوسطي 20 و50 يوماً';
        detail = `يتداول السعر أقل بنسبة ${pct}% من متوسط 20 يوماً (${f20}) ودون متوسط 50 يوماً (${f50}).`;
      } else {
        title = 'السعر ضمن نطاقه الطبيعي';
        detail = `سعر اليوم قريب من متوسط 20 يوماً (${f20}).`;
      }
    } else if (lang === 'fr') {
      if (isExpensive) {
        title = "Le prix est plus cher que d'habitude";
        detail = `Le cours dépasse la moyenne 50 jours (${f50}) et se situe ${pct} % au-dessus de la moyenne 20 jours. Les prix corrigent souvent d'ici.`;
      } else if (isCheapDip) {
        title = "Le prix est moins cher que d'habitude";
        detail = `Le cours est ${pct} % sous sa moyenne à 20 jours (${f20}) dans un marché porteur — un repli propice à l'achat.`;
      } else if (isBounceBelow50) {
        title = 'Au-dessus de la moy. 20 j, sous la moy. 50 j';
        detail = `Le cours est ${pct} % au-dessus de sa moyenne 20 jours (${f20}) mais reste sous la moyenne 50 jours (${f50}) — simple rebond court.`;
      } else if (regime < 0 && effectivePrice <= s20) {
        title = 'Cours sous les moyennes 20 et 50 jours';
        detail = `Le cours évolue ${pct} % sous sa moyenne 20 jours (${f20}) et sous la moyenne 50 jours (${f50}).`;
      } else {
        title = 'Le prix est dans sa plage normale';
        detail = `Le cours du jour évolue normalement autour de sa moyenne à 20 jours (${f20}).`;
      }
    } else if (lang === 'ur') {
      if (isExpensive) {
        title = 'قیمت معمول سے مہنگی ہے';
        detail = `آج کی قیمت 50 دن کی اوسط (${f50}) سے اوپر اور 20 دن کی اوسط سے ${pct}% زیادہ ہے۔ یہاں سے قیمتیں اکثر واپس آتی ہیں۔`;
      } else if (isCheapDip) {
        title = 'قیمت معمول سے سستی ہے';
        detail = `آج کی قیمت بڑھتے رجحان میں اپنی 20 دن کی اوسط (${f20}) سے ${pct}% کم ہے — خریداری کا اچھا موقع۔`;
      } else if (isBounceBelow50) {
        title = '20 دن کی اوسط سے اوپر، 50 دن کی اوسط سے نیچے';
        detail = `قیمت 20 دن کی اوسط (${f20}) سے ${pct}% اوپر ہے مگر ابھی 50 دن کی اوسط (${f50}) سے نیچے ہے — یہ صرف مختصر اچھال ہے۔`;
      } else if (regime < 0 && effectivePrice <= s20) {
        title = 'قیمت 20 اور 50 دن کی اوسط سے نیچے ہے';
        detail = `قیمت 20 دن کی اوسط (${f20}) سے ${pct}% نیچے اور 50 دن کی اوسط (${f50}) سے کم ہے۔`;
      } else {
        title = 'قیمت اپنی معمول کی حد میں ہے';
        detail = `آج کی قیمت اپنی 20 دن کی اوسط (${f20}) کے قریب معمول کے مطابق ہے۔`;
      }
    } else {
      if (isExpensive) {
        title = 'Price is more expensive than usual';
        detail = `Today's price is above the 50-day average (${f50}) and ${pct}% above its 20-day average. Prices often pull back from here.`;
      } else if (isCheapDip) {
        title = 'Price is cheaper than usual';
        detail = `Today's price is ${pct}% below its 20-day average (${f20}) within an uptrend — a typical buying opportunity.`;
      } else if (isBounceBelow50) {
        title = 'Above 20-day average, still below 50-day';
        detail = `Price bounced ${pct}% above its 20-day average (${f20}), but remains below the 50-day average (${f50}) — not expensive.`;
      } else if (regime < 0 && effectivePrice <= s20) {
        title = 'Below both 20-day and 50-day averages';
        detail = `Today's price is ${pct}% below its 20-day average (${f20}) and under the 50-day average (${f50}).`;
      } else {
        title = 'Price is in its normal range';
        detail = `Today's price is tracking normally relative to its 20-day average (${f20}).`;
      }
    }
    factors.push({ id: 'range', weight: 0.25, score: s, title, detail });
  }

  // 3. RSI – strength / overbought-oversold in regime context (weight 0.15)
  {
    let s: number;
    if (r < 34) {
      s = regime >= -0.1 ? clamp((42 - r) / 15, 0, 1) : 0.35;
    } else if (aboveSma50 && ((stretch50 > 0.08 && r > 66) || (regime < -0.25 && r > 65))) {
      s = -clamp((r - 56) / 15, 0, 1);
    } else if (regime >= 0 && aboveSma50) {
      s = clamp((r - 45) / 25, -0.3, 0.7);
    } else if (regime < -0.25 && effectivePrice <= s20) {
      s = -clamp((55 - r) / 18, 0, 0.9);
    } else {
      s = clamp((50 - r) / 30, -0.3, 0.3);
    }

    const rv = r.toFixed(0);
    const overboughtAbove50 = r > 70 && aboveSma50;
    let title: string;
    let detail: string;
    if (lang === 'ar') {
      title = r < 30 ? 'الذهب في منطقة تشبع بيعي' : overboughtAbove50 ? 'الذهب في منطقة تشبع شرائي' : r < 42 ? 'ضغط البيع مرتفع' : r > 58 ? 'زخم الشراء قوي' : 'توازن بين المشترين والبائعين';
      detail =
        r < 30
          ? `كانت عمليات البيع كثيفة مؤخراً (مؤشر القوة ${rv} من 100). غالباً ما ترتد الأسعار بعد ذلك.`
          : overboughtAbove50
            ? `كانت عمليات الشراء قوية جداً فوق متوسط 50 يوماً (مؤشر القوة ${rv} من 100). غالباً ما يتبع ذلك تهدئة.`
            : `مؤشر القوة النسبية (RSI) هو ${rv} من 100.`;
    } else if (lang === 'fr') {
      title = r < 30 ? "L'or semble survendu" : overboughtAbove50 ? "L'or semble suracheté" : r < 42 ? 'La pression vendeuse est forte' : r > 58 ? 'La dynamique acheteuse est soutenue' : 'Acheteurs et vendeurs sont équilibrés';
      detail =
        r < 30
          ? `Les ventes ont été intenses récemment (RSI ${rv} sur 100). Les prix rebondissent souvent après cela.`
          : overboughtAbove50
            ? `Les achats ont été très forts au-dessus de la moyenne 50 jours (RSI ${rv} sur 100). Une accalmie suit souvent.`
            : `L'indice de force relative (RSI) est à ${rv} sur 100.`;
    } else if (lang === 'ur') {
      title = r < 30 ? 'سونا زیادہ فروخت ہو چکا (Oversold)' : overboughtAbove50 ? 'سونا زیادہ خریدا جا چکا (Overbought)' : r < 42 ? 'فروخت کا دباؤ زیادہ ہے' : r > 58 ? 'خریداری کی رفتار مضبوط ہے' : 'خریدار اور فروخت کنندگان متوازن ہیں';
      detail =
        r < 30
          ? `حال ہی میں فروخت کافی تیز رہی ہے (RSI 100 میں سے ${rv})۔ اس کے بعد قیمتیں اکثر سنبھلتی ہیں۔`
          : overboughtAbove50
            ? `50 دن کی اوسط سے اوپر خریداری بہت تیز رہی ہے (RSI 100 میں سے ${rv})۔ اس کے بعد اکثر ٹھہراؤ آتا ہے۔`
            : `طاقت کا اشاریہ (RSI) 100 میں سے ${rv} ہے۔`;
    } else {
      title = r < 30 ? 'Gold looks oversold' : overboughtAbove50 ? 'Gold looks overbought' : r < 42 ? 'Selling pressure is high' : r > 58 ? 'Buying strength is firm' : 'Buyers and sellers are balanced';
      detail =
        r < 30
          ? `Selling has been heavy lately (RSI ${rv} of 100). Prices often bounce back after this.`
          : overboughtAbove50
            ? `Buying has been very strong above the 50-day average (RSI ${rv} of 100). A cool-down often follows.`
            : `The strength index (RSI) is ${rv} of 100.`;
    }
    factors.push({ id: 'rsi', weight: 0.15, score: s, title, detail });
  }

  // 4. Momentum – MACD histogram + short-term trend alignment (weight 0.15)
  {
    const h = m.hist;
    const hNow = last(h) ?? 0;
    const crossedUp = h.slice(-4, -1).some((x) => x != null && x < 0) && hNow > 0;
    const crossedDown = h.slice(-4, -1).some((x) => x != null && x > 0) && hNow < 0;
    const s = stretch50 > 0.10 ? -0.5 : clamp(0.55 * clamp(hNow / (a * 0.4 || 1)) + 0.45 * clamp((effectivePrice / s20 - 1) * 20));
    let title: string;
    let detail: string;
    if (lang === 'ar') {
      title = crossedUp ? 'تحول الزخم للتو إلى إيجابي' : crossedDown ? 'تحول الزخم للتو إلى سلبي' : hNow > 0 ? 'الزخم قصير الأمد إيجابي' : 'الزخم قصير الأمد سلبي';
      detail = crossedUp
        ? 'بدأت الأسعار في اكتساب سرعة نحو الصعود — وهي غالباً إشارة مبكرة للارتفاع.'
        : crossedDown
          ? 'بدأت الأسعار في فقدان سرعتها — وهي غالباً إشارة مبكرة للانخفاض.'
          : hNow > 0
            ? 'خلال الأسابيع القليلة الماضية اكتسبت الأسعار زخماً صعودياً.'
            : 'خلال الأسابيع القليلة الماضية فقدت الأسعار بعض زخمها.';
    } else if (lang === 'fr') {
      title = crossedUp ? 'Le momentum vient de passer positif' : crossedDown ? 'Le momentum vient de passer négatif' : hNow > 0 ? 'Le momentum à court terme est positif' : 'Le momentum à court terme est négatif';
      detail = crossedUp
        ? "Les prix commencent à accélérer à la hausse — souvent le signe précurseur d'une montée."
        : crossedDown
          ? "Les prix commencent à s'essouffler — souvent le signe précurseur d'un repli."
          : hNow > 0
            ? 'Au cours des dernières semaines, les prix ont gagné en vitesse à la hausse.'
            : 'Au cours des dernières semaines, les prix ont perdu de leur vitesse.';
    } else if (lang === 'ur') {
      title = crossedUp ? 'رفتار ابھی مثبت ہوئی ہے' : crossedDown ? 'رفتار ابھی منفی ہوئی ہے' : hNow > 0 ? 'مختصر مدتی رفتار مثبت ہے' : 'مختصر مدتی رفتار منفی ہے';
      detail = crossedUp
        ? 'قیمتیں اوپر کی طرف تیزی پکڑ رہی ہیں — جو اکثر اضافے کی ابتدائی علامت ہوتی ہے۔'
        : crossedDown
          ? 'قیمتوں کی رفتار کم ہو رہی ہے — جو اکثر کمی کی ابتدائی علامت ہوتی ہے۔'
          : hNow > 0
            ? 'پچھلے چند ہفتوں کے دوران قیمتوں میں اوپر کی طرف تیزی آئی ہے۔'
            : 'پچھلے چند ہفتوں کے دوران قیمتوں کی رفتار کم ہوئی ہے۔';
    } else {
      title = crossedUp ? 'Momentum just turned positive' : crossedDown ? 'Momentum just turned negative' : hNow > 0 ? 'Short-term momentum is positive' : 'Short-term momentum is negative';
      detail = crossedUp
        ? 'Prices have started to pick up speed upward — often an early sign of a rise.'
        : crossedDown
          ? 'Prices have started to lose speed — often an early sign of a dip.'
          : hNow > 0
            ? 'Over the last few weeks prices have been gaining speed upward.'
            : 'Over the last few weeks prices have been losing speed.';
    }
    factors.push({ id: 'momentum', weight: 0.15, score: s, title, detail });
  }

  // Preliminary score + C.1 / C.3 consistency checks before finalizing forecast & headline
  let fs = forecastFlat ? 0 : clamp(forecastChange / (vol * Math.sqrt(7) || 0.01));
  const forecastWeight = 0.10;
  const baseWeighted = factors.reduce((sum, f) => sum + f.weight * f.score, 0) + forecastWeight * fs;
  const totalWeight = factors.reduce((sum, f) => sum + f.weight, 0) + forecastWeight;
  let score = Math.round((baseWeighted / totalWeight) * 100);

  // C.1: When trend is DOWN and price is above SMA20 (unless overbought spike above SMA50), wait ("Downtrend, short bounce, wait").
  const isDowntrendBounce = trendDown && effectivePrice > s20 && !(aboveSma50 && r > 65);
  if (isDowntrendBounce) {
    score = clamp(score, -14, 14);
  }

  let action = actionFor(score);

  // C.3: Headline and forecast must never contradict each other.
  if (!forecastFlat) {
    const dampForecastToFlat = () => {
      forecast = forecast.map((pt) => {
        const dampedVal = effectivePrice + (pt.value - effectivePrice) * 0.1;
        const halfBand = (pt.hi - pt.lo) / 2;
        return { time: pt.time, value: dampedVal, lo: Math.max(0.01, dampedVal - halfBand), hi: dampedVal + halfBand };
      });
      const newEnd = forecast.length ? last(forecast).value : effectivePrice;
      forecastChange = newEnd / effectivePrice - 1;
      forecastFlat = true;
      fs = 0;
    };

    if (forecastChange >= vol && actionGroup(action) === 'sell') {
      if (aboveSma50 && r > 65) {
        dampForecastToFlat();
      } else {
        action = 'hold';
        score = Math.max(score, -14);
      }
    } else if (forecastChange <= -vol && actionGroup(action) === 'buy') {
      if (r < 35 && regime >= 0) {
        dampForecastToFlat();
      } else {
        action = 'hold';
        score = Math.min(score, 14);
      }
    }
  }

  // 5. Forecast (weight 0.10) — flat whenever |forecastChange| < 1 daily sigma (`vol`)
  {
    const f = last(forecast);
    const pct = Math.abs(forecastChange * 100).toFixed(1);
    const upFc = forecastChange > 0;
    let title: string;
    let detail: string;
    if (lang === 'ar') {
      title = forecastFlat ? 'التوقعات: مستقر تقريباً الأسبوع القادم' : `التوقعات: ${upFc ? 'ارتفاع' : 'انخفاض'} بنحو ${pct}% الأسبوع القادم`;
      detail = f
        ? forecastFlat
          ? `التغير المتوقع أقل من التذبذب اليومي المعتاد (±${(vol * 100).toFixed(1)}%)، مع نطاق مرجح بين ${fmt(f.lo)} و${fmt(f.hi)}.`
          : `بناءً على الاتجاه الأخير، يتوقع نموذجنا حوالي ${fmt(f.value)} خلال 7 أيام (غالباً بين ${fmt(f.lo)} و${fmt(f.hi)}). ${upFc ? 'الشراء مبكراً قد يسبق الارتفاع.' : 'الانتظار قد يمنحك سعراً أفضل.'}`
        : 'لا توجد بيانات كافية للتوقع.';
    } else if (lang === 'fr') {
      title = forecastFlat ? 'Prévision : quasi stable la semaine prochaine' : `Prévision : ${upFc ? 'hausse' : 'baisse'} d'environ ${pct} % la semaine prochaine`;
      detail = f
        ? forecastFlat
          ? `La variation projetée est inférieure à la volatilité quotidienne habituelle (±${(vol * 100).toFixed(1)} %), dans une fourchette probable de ${fmt(f.lo)} à ${fmt(f.hi)}.`
          : `Selon la tendance récente, notre modèle prévoit environ ${fmt(f.value)} dans 7 jours (probablement entre ${fmt(f.lo)} et ${fmt(f.hi)}). ${upFc ? 'Acheter tôt peut devancer une hausse.' : 'Attendre peut offrir un meilleur prix.'}`
        : 'Pas assez de données pour une prévision.';
    } else if (lang === 'ur') {
      title = forecastFlat ? 'پیشگوئی: اگلے ہفتے تقریباً مستحکم' : `پیشگوئی: اگلے ہفتے تقریباً ${pct}% ${upFc ? 'اضافہ' : 'کمی'}`;
      detail = f
        ? forecastFlat
          ? `متوقع تبدیلی روزانہ کی عام حرکت (±${(vol * 100).toFixed(1)}%) سے کم ہے، اور قیمت غالباً ${fmt(f.lo)} اور ${fmt(f.hi)} کے درمیان رہے گی۔`
          : `حالیہ رجحان کی بنیاد پر، ہمارا ماڈل 7 دن میں تقریباً ${fmt(f.value)} کی توقع رکھتا ہے (غالباً ${fmt(f.lo)} اور ${fmt(f.hi)} کے درمیان)۔ ${upFc ? 'جلد خریداری اضافے سے پہلے فائدہ دے سکتی ہے۔' : 'انتظار کرنے سے بہتر قیمت مل سکتی ہے۔'}`
        : 'پیشگوئی کے لیے کافی ڈیٹا موجود نہیں۔';
    } else {
      title = forecastFlat ? 'Forecast: roughly flat next week' : `Forecast: ${upFc ? 'up' : 'down'} about ${pct}% next week`;
      detail = f
        ? forecastFlat
          ? `Projected change is within one typical daily move (±${(vol * 100).toFixed(1)}%), with a likely 7-day range between ${fmt(f.lo)} and ${fmt(f.hi)}.`
          : `Based on the recent trend, our model expects around ${fmt(f.value)} in 7 days (likely between ${fmt(f.lo)} and ${fmt(f.hi)}). ${upFc ? 'Buying sooner may beat a rise.' : 'Waiting may give a better price.'}`
        : 'Not enough data for a forecast.';
    }
    factors.push({ id: 'forecast', weight: forecastWeight, score: fs, title, detail });
  }

  const wsum = factors.reduce((s, f) => s + f.weight, 0);
  const sign = Math.sign(score) || 1;
  const agree = factors.filter((f) => Math.sign(f.score) === sign).reduce((s, f) => s + f.weight, 0) / wsum;
  const confidence = Math.round(clamp(25 + 45 * agree + 0.6 * Math.abs(score), 0, 95));
  const confidenceLevel: ConfidenceLevel =
    action === 'hold' || agree < 0.55
      ? 'low'
      : (action === 'strong-buy' || action === 'strong-sell') && agree >= 0.65
        ? 'high'
        : 'medium';

  const top = [...factors]
    .filter((f) => Math.sign(f.score) === sign && Math.abs(f.score) > 0.2)
    .sort((x, y) => Math.abs(y.score * y.weight) - Math.abs(x.score * x.weight))
    .slice(0, 2)
    .map((f) => (lang === 'en' || lang === 'fr' ? f.title.toLowerCase() : f.title));

  const weekdays = weekdayPattern(effectiveDaily);
  const cheapestDay = weekdays.reduce((b, x) => (x.n && x.avg < b.avg ? x : b), weekdays[1]).key;
  const hours = hourly.length >= MIN_HOURLY_CANDLES ? hourPattern(hourly) : [];
  const cheapestHour = hours.length ? hours.reduce((b, x) => (x.n && x.avg < b.avg ? x : b), hours[0]).key : null;
  const forecastLowIndex = forecast.reduce((bi, x, i, arr) => (x.value < arr[bi].value ? i : bi), 0);

  // Select headline & summary:
  // - Downtrend + price > SMA20 -> "Downtrend, short bounce, wait"
  // - Sell when price <= SMA50 -> downtrend caution wording (never call price expensive below SMA50)
  // - Otherwise -> standard localized action text
  let actText: { headline: string; summary: string };
  if (isDowntrendBounce) {
    actText = DOWNTREND_BOUNCE_I18N[lang] ?? DOWNTREND_BOUNCE_I18N.en;
  } else if ((action === 'sell' || action === 'strong-sell') && !aboveSma50) {
    actText = DOWNTREND_SELL_I18N[lang]?.[action] ?? DOWNTREND_SELL_I18N.en[action];
  } else {
    actText = ACTION_I18N[lang]?.[action] ?? ACTION_I18N.en[action];
  }

  const reasonsSuffix =
    top.length && action !== 'hold'
      ? lang === 'ar'
        ? ` الأسباب الرئيسية: ${top.join(' و')}.`
        : lang === 'fr'
          ? ` Raisons principales : ${top.join(' et ')}.`
          : lang === 'ur'
            ? ` اہم وجوہات: ${top.join(' اور ')}۔`
            : ` Main reasons: ${top.join(' and ')}.`
      : '';

  // C.2: Smart targets — sellAbove must NEVER be below current price, and buyBelow must NEVER be above current price.
  const recent = effectiveDaily.slice(-20);
  const support = Math.min(...recent.map((c) => c.low), effectivePrice);
  const resistance = Math.max(...recent.map((c) => c.high), effectivePrice);
  const minStep = Math.max(vol, 0.005);
  const rawBuy = !aboveSma50 ? Math.min((lo + s20) / 2, lo) : (lo + s20) / 2;
  const rawSell = Math.max((up + s20) / 2, s50 * (1 + minStep));
  const buyReached = effectivePrice <= rawBuy && actionGroup(action) === 'buy';
  const sellReached = effectivePrice >= rawSell && actionGroup(action) === 'sell';
  const buyBelow = rawBuy < effectivePrice ? rawBuy : Math.min(lo, support, effectivePrice * (1 - Math.max(vol, 0.01)));
  const sellAbove = rawSell > effectivePrice ? rawSell : Math.max(up, resistance, effectivePrice * (1 + Math.max(vol, 0.01)));

  return {
    score,
    action,
    headline: actText.headline,
    summary: actText.summary + reasonsSuffix,
    confidence,
    confidenceLevel,
    factors,
    forecast,
    forecastChange,
    forecastFlat,
    targets: {
      buyBelow,
      sellAbove,
      buyReached,
      sellReached,
      support,
      resistance,
    },
    stats: {
      price: effectivePrice,
      prevClose,
      change1d: effectivePrice / prevClose - 1,
      change7d: effectivePrice / closes[Math.max(0, n - 8)] - 1,
      change30d: effectivePrice / closes[Math.max(0, n - 31)] - 1,
      change1y: n >= 366 ? effectivePrice / closes[n - 366] - 1 : null,
      rsi: r,
      sma20: s20,
      sma50: s50,
      sma200: s200,
      vol,
      high52: Math.max(...year, effectivePrice),
      low52: Math.min(...year, effectivePrice),
      dayHigh: Math.max(today.high, effectivePrice),
      dayLow: Math.min(today.low, effectivePrice),
    },
    best: { weekdays, cheapestDay, hours, cheapestHour, forecastLowIndex },
  };
}
