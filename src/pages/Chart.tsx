import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  analysis, daily, hourly, loadRange, money, month4h, RANGES, rate, seriesChange, settings, sources, spot, t, toDisplay, unitLabel,
} from '../store.ts';
import type { Range } from '../store.ts';
import { Card, Change, Segmented, Toggle } from '../components/ui.tsx';
import { PriceChart } from '../components/PriceChart.tsx';
import { resolveTodayRef, utcDayStart } from '../lib/analysis.ts';
import type { Candle } from '../lib/types.ts';

export function ChartPage() {
  const [range, setRange] = useState<Range>('1M');
  const [kind, setKind] = useState<'area' | 'candles'>('area');
  const [showAvg, setAvg] = useState(false);
  const [showBands, setBands] = useState(false);
  const [showForecast, setForecast] = useState(true);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [err, setErr] = useState('');
  const st = settings.value;
  const a = analysis.value;
  const s = spot.value;
  const src = sources.value;
  const sameFeed = !src.spot || !src.candles || src.spot === src.candles;
  const livePrice = sameFeed ? s?.price : undefined;
  const dayKey = s?.time ? utcDayStart(s.time) : 0;

  useEffect(() => {
    let alive = true;
    setErr('');
    loadRange(range)
      .then((c) => alive && setCandles(c))
      .catch((e) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [range, src.candles, daily.value, hourly.value, month4h.value, dayKey]);

  // Append an initial bar for today on UTC rollover (daily ranges only) so PriceChart
  // updates today's bar on live ticks without overwriting yesterday's completed candle.
  const baseCandles = useMemo(() => {
    if (!candles.length || !sameFeed || RANGES[range].interval !== '1d' || !dayKey) return candles;
    const ref = resolveTodayRef(candles, dayKey * 1000);
    if (!ref || ref.hasTodayCandle) return candles;
    return [
      ...candles,
      { time: ref.dayStart, open: ref.prevClose, high: ref.prevClose, low: ref.prevClose, close: ref.prevClose },
    ];
  }, [candles, sameFeed, range, dayKey]);

  // keep the last candle in sync with the same-source live price
  const live = useMemo(() => {
    if (!baseCandles.length || !livePrice) return baseCandles;
    const c = [...baseCandles];
    const l = { ...c[c.length - 1] };
    l.close = livePrice;
    l.high = Math.max(l.high, livePrice);
    l.low = Math.min(l.low, livePrice);
    c[c.length - 1] = l;
    return c;
  }, [baseCandles, livePrice]);

  const liveDaily = useMemo(() => {
    const d = daily.value;
    if (!d.length || !livePrice) return d;
    const ref = resolveTodayRef(d, s?.time);
    const c = [...d];
    if (ref && !ref.hasTodayCandle) {
      c.push({
        time: ref.dayStart,
        open: ref.prevClose,
        high: Math.max(ref.prevClose, livePrice),
        low: Math.min(ref.prevClose, livePrice),
        close: livePrice,
      });
      return c;
    }
    const l = { ...c[c.length - 1] };
    l.close = livePrice;
    l.high = Math.max(l.high, livePrice);
    l.low = Math.min(l.low, livePrice);
    c[c.length - 1] = l;
    return c;
  }, [daily.value, livePrice, s?.time]);

  const r = rate.value;
  // only recompute the forecast overlay when the underlying daily data changes (not on every tick)
  const forecast = useMemo(() => a?.forecast, [daily.value, !!a]);
  const conv = useMemo(() => (x: number) => toDisplay(x), [st.currency, st.unit, st.karat, r]);
  const fmt = useMemo(() => (x: number) => money(x), [st.currency, st.lang]);
  const pctChange = range === '1Y' && live.length < 366 ? null : seriesChange(live, livePrice);
  const intraday = RANGES[range].interval !== '1d';
  const forecastAllowed = range !== '1D' && range !== '1W';

  return (
    <div class="stack">
      <Card>
        <div class="chart-head">
          <div>
            <div class="muted small">{unitLabel()}</div>
            <div class="chart-price">{s ? money(toDisplay(s.price)) : '—'}</div>
            <div class="small">
              <Change value={pctChange} /> <span class="muted">{t(RANGES[range].labelKey)}</span>
            </div>
          </div>
          <Segmented<'area' | 'candles'> small value={kind} options={[{ value: 'area', label: t('chart.line') }, { value: 'candles', label: t('chart.candles') }]} onChange={setKind} />
        </div>
        <Segmented<Range> value={range} options={(Object.keys(RANGES) as Range[]).map((k) => ({ value: k, label: k }))} onChange={setRange} />
        {err ? (
          <div class="empty">{t('chart.loadError')} {err}</div>
        ) : live.length ? (
          <PriceChart
            candles={baseCandles}
            dailyCandles={liveDaily}
            livePrice={livePrice}
            conv={conv}
            format={fmt}
            kind={kind}
            showAvg={showAvg}
            showBands={showBands}
            forecast={showForecast && forecastAllowed ? forecast : undefined}
            intraday={intraday}
            theme={st.theme}
            lang={st.lang}
          />
        ) : (
          <div class="chart skeleton" />
        )}
        <div class="legend">
          {showAvg && <><span><i style={{ background: '#3b82f6' }} />{t('chart.sma20')}</span><span><i style={{ background: '#a855f7' }} />{t('chart.sma50')}</span></>}
          {showBands && <span><i style={{ background: 'var(--text-3)' }} />{t('chart.bands')}</span>}
          {showForecast && forecastAllowed && <span><i style={{ background: 'var(--gold)' }} />{t('chart.forecast')}</span>}
        </div>
      </Card>
      <Card title={t('chart.tools')}>
        <Toggle label={t('chart.toggleForecast')} checked={showForecast} onChange={setForecast} />
        <Toggle label={t('chart.toggleAvg')} checked={showAvg} onChange={setAvg} />
        <Toggle label={t('chart.toggleBands')} checked={showBands} onChange={setBands} />
        <p class="muted small">{t('chart.tip')}</p>
      </Card>
    </div>
  );
}
