/**
 * Market data access with automatic parallel fallbacks. Works in browsers, service workers and Node 18+.
 *
 * Uses ONE PAXG-USD source for both the live price and OHLC candles so spot and history never diverge:
 *   1. Kraken (PAXG)   — PAXGUSD (preferred)
 *   2. Coinbase (PAXG) — PAXG-USD (preferred; 1h->4h aggregation & paged 1d history)
 *   3. Binance (PAXG)  — PAXGUSDT (last fallback; geo-blocked in some regions)
 *
 * FX rates: open.er-api.com and frankfurter.app raced in parallel.
 */
import type { Candle, Spot } from './types.ts';

export const SOURCE_TIMEOUT_MS = 4000;

export type Interval = '15m' | '1h' | '4h' | '1d';
export const INTERVAL_SEC: Record<Interval, number> = { '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };

async function getJson(url: string, parentSignal?: AbortSignal, timeoutMs = SOURCE_TIMEOUT_MS): Promise<any> {
  const ctrl = new AbortController();
  const onParentAbort = () => ctrl.abort(parentSignal?.reason);
  if (parentSignal) {
    if (parentSignal.aborted) throw parentSignal.reason ?? new Error('aborted');
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(new Error(`timeout after ${timeoutMs}ms`)), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason ?? new Error('aborted'));
    const onAbort = () => {
      clearTimeout(id);
      reject(signal.reason ?? new Error('aborted'));
    };
    const id = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export interface SourceAttempt<T> {
  source: string;
  /** Optional head-start delay (ms) so preferred sources win when healthy while still racing in parallel */
  staggerMs?: number;
  run: (signal: AbortSignal) => Promise<T>;
}

/**
 * Races sources in parallel using Promise.any, cancelling slower sources once one succeeds.
 * If `preferredSource` is provided, tries that single source first to preserve source consistency,
 * falling back to racing the remaining sources only if it fails.
 */
export async function raceSources<T>(
  attempts: SourceAttempt<T>[],
  preferredSource?: string,
): Promise<{ value: T; source: string }> {
  if (preferredSource) {
    const pref = attempts.find((a) => a.source === preferredSource);
    if (pref) {
      const ctrl = new AbortController();
      try {
        return { value: await pref.run(ctrl.signal), source: pref.source };
      } catch {
        // Preferred source failed; fall through to parallel race of remaining sources.
      }
    }
  }

  const remaining = preferredSource ? attempts.filter((a) => a.source !== preferredSource) : attempts;
  const pool = remaining.length ? remaining : attempts;
  const ctrl = new AbortController();
  try {
    return await Promise.any(
      pool.map(async (a) => {
        if (a.staggerMs) await delay(a.staggerMs, ctrl.signal);
        const value = await a.run(ctrl.signal);
        return { value, source: a.source };
      }),
    );
  } catch (err) {
    const reasons =
      err instanceof AggregateError
        ? err.errors.map((e: any, i: number) => `${pool[i]?.source ?? i}: ${e?.message ?? e}`).join('; ')
        : (err as Error).message;
    throw new Error(`All data sources failed (${reasons})`);
  } finally {
    ctrl.abort();
  }
}

function num(x: unknown): number {
  const n = Number(x);
  if (!isFinite(n) || n <= 0) throw new Error('invalid number');
  return n;
}

function validCandles(c: Candle[]): Candle[] {
  const map = new Map<number, Candle>();
  for (const k of c) {
    if (isFinite(k.time) && isFinite(k.close) && k.close > 0 && isFinite(k.open) && isFinite(k.high) && isFinite(k.low)) {
      map.set(k.time, k);
    }
  }
  const out = [...map.values()].sort((a, b) => a.time - b.time);
  if (out.length < 2) throw new Error('no candles');
  return out;
}

/**
 * Aggregates finer-grained candles (e.g. four 3600s 1h candles) into coarser UTC-aligned buckets
 * (e.g. 14400s 4h candles). Preserves chronological open/high/low/close per bucket.
 */
export function aggregateCandles(candles: Candle[], bucketSec = 14400): Candle[] {
  const sorted = [...candles]
    .filter((k) => isFinite(k.close) && k.close > 0)
    .sort((a, b) => a.time - b.time);
  const buckets = new Map<number, Candle>();
  for (const c of sorted) {
    const bt = Math.floor(c.time / bucketSec) * bucketSec;
    const prev = buckets.get(bt);
    if (!prev) {
      buckets.set(bt, { time: bt, open: c.open, high: c.high, low: c.low, close: c.close });
    } else {
      prev.high = Math.max(prev.high, c.high);
      prev.low = Math.min(prev.low, c.low);
      prev.close = c.close;
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

// ---------------------------------------------------------------- provider implementations

async function krakenSpot(signal: AbortSignal): Promise<number> {
  const j = await getJson('https://api.kraken.com/0/public/Ticker?pair=PAXGUSD', signal);
  if (j.error?.length) throw new Error(j.error.join(','));
  const key = Object.keys(j.result ?? {})[0];
  if (!key) throw new Error('empty ticker');
  return num(j.result[key].c[0]);
}

async function coinbaseSpot(signal: AbortSignal): Promise<number> {
  const j = await getJson('https://api.exchange.coinbase.com/products/PAXG-USD/ticker', signal);
  return num(j.price);
}

async function binanceSpot(signal: AbortSignal): Promise<number> {
  try {
    const j = await getJson('https://api.binance.com/api/v3/ticker/price?symbol=PAXGUSDT', signal);
    return num(j.price);
  } catch {
    const j = await getJson('https://data-api.binance.vision/api/v3/ticker/price?symbol=PAXGUSDT', signal);
    return num(j.price);
  }
}

async function krakenCandles(interval: Interval, limit: number, signal: AbortSignal): Promise<Candle[]> {
  const j = await getJson(`https://api.kraken.com/0/public/OHLC?pair=PAXGUSD&interval=${INTERVAL_SEC[interval] / 60}`, signal);
  if (j.error?.length) throw new Error(j.error.join(','));
  const key = Object.keys(j.result ?? {}).find((k) => k !== 'last');
  if (!key) throw new Error('empty OHLC');
  return validCandles(
    (j.result[key] as any[]).map((k) => ({ time: Number(k[0]), open: +k[1], high: +k[2], low: +k[3], close: +k[4] })),
  ).slice(-limit);
}

/**
 * Coinbase Exchange candle fetcher:
 * - Coinbase has no 4h (14400s) granularity -> requests 3600s (1h) candles and aggregates 4 into 1.
 * - Pages requests in 290-bar windows so 300+ daily candles (up to ~580+) are available for SMA200 & 1Y.
 */
async function coinbaseCandles(interval: Interval, limit: number, signal: AbortSignal): Promise<Candle[]> {
  const is4h = interval === '4h';
  const g = is4h ? 3600 : INTERVAL_SEC[interval];
  const rawNeeded = is4h ? limit * 4 + 4 : Math.min(limit, 900);

  const nowSec = Math.floor(Date.now() / 1000);
  const nowBucket = Math.floor(nowSec / g) * g;

  let rawRows: number[][];
  if (rawNeeded <= 300) {
    rawRows = await getJson(`https://api.exchange.coinbase.com/products/PAXG-USD/candles?granularity=${g}`, signal);
  } else {
    const pageSize = 290;
    const pages = Math.min(5, Math.ceil(rawNeeded / pageSize));
    const responses = await Promise.all(
      Array.from({ length: pages }, (_, i) => {
        const endSec = i === 0 ? nowSec : nowBucket - i * pageSize * g;
        const startSec = nowBucket - (i + 1) * pageSize * g;
        const startIso = new Date(startSec * 1000).toISOString();
        const endIso = new Date(endSec * 1000).toISOString();
        return getJson(
          `https://api.exchange.coinbase.com/products/PAXG-USD/candles?granularity=${g}&start=${startIso}&end=${endIso}`,
          signal,
        ) as Promise<number[][]>;
      }),
    );
    rawRows = responses.flat();
  }

  const parsed = validCandles(
    rawRows
      .map((k) => ({ time: Number(k[0]), low: +k[1], high: +k[2], open: +k[3], close: +k[4] }))
      .filter((k) => k.time <= nowBucket),
  );

  if (interval === '1d' && limit >= 200 && parsed.length < 300) {
    throw new Error(`Coinbase returned only ${parsed.length} daily candles (<300)`);
  }

  const out = is4h ? aggregateCandles(parsed, 14400) : parsed;
  if (out.length < 2) throw new Error('no aggregated candles');
  return out.slice(-limit);
}

async function binanceCandles(interval: Interval, limit: number, signal: AbortSignal): Promise<Candle[]> {
  const q = `symbol=PAXGUSDT&interval=${interval}&limit=${Math.min(limit, 1000)}`;
  let j: any[];
  try {
    j = await getJson(`https://api.binance.com/api/v3/klines?${q}`, signal);
  } catch {
    j = await getJson(`https://data-api.binance.vision/api/v3/klines?${q}`, signal);
  }
  return validCandles(
    j.map((k) => ({ time: Number(k[0]) / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4] })),
  ).slice(-limit);
}

// ---------------------------------------------------------------- public API

export const PAXG_SOURCES = ['Kraken (PAXG)', 'Coinbase (PAXG)', 'Binance (PAXG)'] as const;

export async function fetchSpot(preferredSource?: string): Promise<Spot> {
  const { value, source } = await raceSources<number>(
    [
      { source: 'Kraken (PAXG)', staggerMs: 0, run: krakenSpot },
      { source: 'Coinbase (PAXG)', staggerMs: 0, run: coinbaseSpot },
      { source: 'Binance (PAXG)', staggerMs: 350, run: binanceSpot },
    ],
    preferredSource,
  );
  return { price: value, time: Date.now(), source };
}

export async function fetchCandles(
  interval: Interval,
  limit: number,
  preferredSource?: string,
): Promise<{ candles: Candle[]; source: string }> {
  const { value, source } = await raceSources<Candle[]>(
    [
      { source: 'Kraken (PAXG)', staggerMs: 0, run: (sig) => krakenCandles(interval, limit, sig) },
      { source: 'Coinbase (PAXG)', staggerMs: 0, run: (sig) => coinbaseCandles(interval, limit, sig) },
      { source: 'Binance (PAXG)', staggerMs: 350, run: (sig) => binanceCandles(interval, limit, sig) },
    ],
    preferredSource,
  );
  return { candles: value, source };
}

export interface MarketBundle {
  spot: Spot;
  daily: Candle[];
  hourly: Candle[];
  month4h: Candle[];
  source: string;
}

/**
 * Fetches live spot, daily candles, hourly candles, and 1-month (4h) candles all from ONE source
 * so live price, Home performance, Chart, Advice, and Alerts never mix feeds.
 */
export async function fetchMarketBundle(
  dailyLimit = 800,
  hourlyLimit = 720,
  preferredSource?: string,
): Promise<MarketBundle> {
  const loadFrom = async (
    spotFn: (s: AbortSignal) => Promise<number>,
    candleFn: (i: Interval, l: number, s: AbortSignal) => Promise<Candle[]>,
    sourceName: string,
    signal: AbortSignal,
  ): Promise<MarketBundle> => {
    const [price, daily, hourly] = await Promise.all([
      spotFn(signal),
      candleFn('1d', dailyLimit, signal),
      candleFn('1h', hourlyLimit, signal),
    ]);
    // Build 1M (30d = 181 4h bars) from the same source's hourly series if it spans >= 180 4h bars,
    // otherwise request 4h directly from the same source.
    let month4h = aggregateCandles(hourly, 14400).slice(-181);
    if (month4h.length < 180) {
      month4h = await candleFn('4h', 181, signal);
    }
    return {
      spot: { price, time: Date.now(), source: sourceName },
      daily,
      hourly,
      month4h,
      source: sourceName,
    };
  };

  const { value } = await raceSources<MarketBundle>(
    [
      { source: 'Kraken (PAXG)', staggerMs: 0, run: (sig) => loadFrom(krakenSpot, krakenCandles, 'Kraken (PAXG)', sig) },
      { source: 'Coinbase (PAXG)', staggerMs: 0, run: (sig) => loadFrom(coinbaseSpot, coinbaseCandles, 'Coinbase (PAXG)', sig) },
      { source: 'Binance (PAXG)', staggerMs: 350, run: (sig) => loadFrom(binanceSpot, binanceCandles, 'Binance (PAXG)', sig) },
    ],
    preferredSource,
  );
  return value;
}

export async function fetchFx(): Promise<{ rates: Record<string, number>; source: string }> {
  const { value, source } = await raceSources<Record<string, number>>([
    {
      source: 'open.er-api.com',
      staggerMs: 0,
      run: async (sig) => {
        const j = await getJson('https://open.er-api.com/v6/latest/USD', sig);
        if (j.result !== 'success') throw new Error('bad response');
        return j.rates;
      },
    },
    {
      source: 'frankfurter.app',
      staggerMs: 100,
      run: async (sig) => {
        const j = await getJson('https://api.frankfurter.app/latest?from=USD', sig);
        return { USD: 1, ...j.rates };
      },
    },
  ]);
  return { rates: value, source };
}

/** Kept for compatibility; single-source PAXG candles use k = 1. */
export function scaleCandles(c: Candle[], k: number): Candle[] {
  if (k === 1) return c;
  return c.map((x) => ({ time: x.time, open: x.open * k, high: x.high * k, low: x.low * k, close: x.close * k }));
}
