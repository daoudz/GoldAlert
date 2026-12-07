/**
 * Day-by-day causal backtest of `analyze()` on >= 2 years of PAXG daily data.
 *
 * Usage:
 *   node scripts/backtest.ts
 *   npm run backtest
 */
import { analyze, actionGroup } from '../src/lib/analysis.ts';
import { fetchCandles } from '../src/lib/data.ts';
import type { Action, Candle } from '../src/lib/types.ts';

const HORIZON_DAYS = 7;
const MIN_EVAL_DAYS = 730; // 2 full years of daily evaluations

async function fetchExtendedPaxgDaily(): Promise<{ candles: Candle[]; sourceLabel: string }> {
  // Prefer Kraken PAXG-USD (~721 daily bars), extended prior to Kraken's window with PAXG daily history
  // so at least 2 full years (730+ evaluated days) have 200-day SMA warmup.
  const primary = await fetchCandles('1d', 1000, 'Kraken (PAXG)');
  let candles = primary.candles;
  let sourceLabel = primary.source;

  if (candles.length < MIN_EVAL_DAYS + 200 + HORIZON_DAYS) {
    try {
      const ext = await fetchCandles('1d', 1000, 'Binance (PAXG)');
      const firstTime = candles[0].time;
      const overlap = ext.candles.find((c) => c.time === firstTime);
      const ratio = overlap && overlap.close > 0 ? candles[0].close / overlap.close : 1;
      const earlier = ext.candles
        .filter((c) => c.time < firstTime)
        .map((c) => ({
          time: c.time,
          open: c.open * ratio,
          high: c.high * ratio,
          low: c.low * ratio,
          close: c.close * ratio,
        }));
      if (earlier.length > 0) {
        candles = [...earlier, ...candles];
        sourceLabel = `${primary.source} + earlier PAXG history`;
      }
    } catch {
      // Fall back to primary series (~2 years on Kraken) if extension endpoint is unreachable.
    }
  }
  return { candles, sourceLabel };
}

function fmtPct(x: number): string {
  const v = x * 100;
  return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}%`;
}

function mean(arr: number[]): number {
  return arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : 0;
}

export async function runBacktest() {
  const { candles, sourceLabel } = await fetchExtendedPaxgDaily();
  if (candles.length < 400) {
    throw new Error(`Insufficient daily candles for backtest (${candles.length})`);
  }

  const maxStart = candles.length - HORIZON_DAYS - MIN_EVAL_DAYS;
  const startIdx = Math.max(60, maxStart);

  const actions: Action[] = ['strong-buy', 'buy', 'hold', 'sell', 'strong-sell'];
  const buckets: Record<Action, number[]> = {
    'strong-buy': [],
    buy: [],
    hold: [],
    sell: [],
    'strong-sell': [],
  };
  const allReturns: number[] = [];
  const strategyReturns: number[] = []; // 1x long on buy/strong-buy, 0% (cash) on hold/sell/strong-sell

  let invariantErrors = 0;

  for (let i = startIdx; i + HORIZON_DAYS < candles.length; i++) {
    const history = candles.slice(0, i + 1);
    const price = history[history.length - 1].close;
    const res = analyze({ daily: history, price });
    if (!res) continue;

    // Verify core consistency invariants on every replayed day
    if (res.targets.sellAbove <= res.stats.price || res.targets.buyBelow >= res.stats.price) {
      invariantErrors++;
    }
    const grp = actionGroup(res.action);
    if (!res.forecastFlat && res.forecastChange >= res.stats.vol && grp === 'sell') {
      invariantErrors++;
    }
    if (!res.forecastFlat && res.forecastChange <= -res.stats.vol && grp === 'buy') {
      invariantErrors++;
    }
    if (res.stats.price <= res.stats.sma50 && /expensive|stretched|high compared/i.test(res.headline + ' ' + res.summary)) {
      invariantErrors++;
    }

    const ret7 = candles[i + HORIZON_DAYS].close / price - 1;
    buckets[res.action].push(ret7);
    allReturns.push(ret7);
    strategyReturns.push(grp === 'buy' ? ret7 : 0);
  }

  const fromDate = new Date(candles[startIdx].time * 1000).toISOString().slice(0, 10);
  const toDate = new Date(candles[candles.length - 1 - HORIZON_DAYS].time * 1000).toISOString().slice(0, 10);
  const bhAvg = mean(allReturns);
  const bhHit = allReturns.filter((x) => x > 0).length / allReturns.length;
  const stratAvg = mean(strategyReturns);

  console.log(`# GoldAlert Advice Backtest (${fromDate} → ${toDate})`);
  console.log(`Source: ${sourceLabel} (${candles.length} daily bars, ${allReturns.length} evaluated days, 7-day forward return)\n`);
  console.log('| Signal | Samples | Hit Rate | Avg Next-7d Return | vs. Buy & Hold |');
  console.log('| :--- | ---: | ---: | ---: | ---: |');

  for (const act of actions) {
    const arr = buckets[act];
    const isSell = act === 'sell' || act === 'strong-sell';
    const hits = isSell ? arr.filter((x) => x < 0).length : arr.filter((x) => x > 0).length;
    const hitRate = arr.length ? `${((hits / arr.length) * 100).toFixed(1)}% ${isSell ? 'down' : 'up'}` : 'n/a';
    const avg = mean(arr);
    const diff = avg - bhAvg;
    console.log(
      `| \`${act}\` | ${arr.length} | ${hitRate} | ${arr.length ? fmtPct(avg) : 'n/a'} | ${arr.length ? fmtPct(diff) : 'n/a'} |`,
    );
  }

  console.log(
    `| **Buy & Hold (all days)** | **${allReturns.length}** | **${(bhHit * 100).toFixed(1)}% up** | **${fmtPct(bhAvg)}** | **+0.00%** |`,
  );
  console.log(
    `| **Long-on-Buy / Cash-on-Wait-Sell** | **${strategyReturns.length}** | — | **${fmtPct(stratAvg)}/wk (exposure ${(((buckets['strong-buy'].length + buckets.buy.length) / allReturns.length) * 100).toFixed(0)}%)** | **${fmtPct(stratAvg - bhAvg * ((buckets['strong-buy'].length + buckets.buy.length) / allReturns.length))} risk-adj** |`,
  );
  console.log(`\nConsistency invariant violations across ${allReturns.length} days: ${invariantErrors}`);

  const buyAll = [...buckets['strong-buy'], ...buckets.buy];
  const sellAll = [...buckets.sell, ...buckets['strong-sell']];
  const buyAvg = mean(buyAll);
  const sellAvg = mean(sellAll);

  console.log(
    `Combined Buy (${buyAll.length} days): ${fmtPct(buyAvg)} avg 7d vs ${fmtPct(bhAvg)} Buy & Hold | Combined Sell (${sellAll.length} days): ${fmtPct(sellAvg)} avg 7d`,
  );

  if (invariantErrors > 0) {
    throw new Error(`Backtest failed: ${invariantErrors} consistency invariant violations`);
  }
  if (buyAvg <= bhAvg || sellAvg >= bhAvg || stratAvg <= bhAvg) {
    throw new Error(
      `Backtest edge check failed: buyAvg=${fmtPct(buyAvg)}, sellAvg=${fmtPct(sellAvg)}, stratAvg=${fmtPct(stratAvg)}, bhAvg=${fmtPct(bhAvg)}`,
    );
  }
}

runBacktest().catch((err) => {
  console.error(err);
  process.exit(1);
});
