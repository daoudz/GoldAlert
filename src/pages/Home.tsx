import { useEffect, useState } from 'preact/hooks';
import {
  analysis, hourly, money, performance, prevSpot, rate, rates, settings, spot, status, t, toDisplay, unitLabel, updateSettings, marketOpen, sources,
} from '../store.ts';
import { Card, Change, Gauge, Icon, Segmented, Sparkline, Toggle, ACTION_COLORS } from '../components/ui.tsx';
import { calculateShopPrice, FALLBACK_RATES, KARATS, UNITS } from '../lib/units.ts';
import type { MakingMode } from '../lib/units.ts';
import { KARAT_NOTES, UNIT_TEXT } from '../lib/i18n.ts';
import type { Karat, Unit } from '../lib/types.ts';
import { formatMoney, timeAgo } from '../lib/format.ts';
import { NISAB_GRAMS, sarPerGram24kFromSpot } from '../lib/zakat.ts';

function useTick(ms: number) {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

function HeroPrice() {
  useTick(5000);
  const s = spot.value;
  const a = analysis.value;
  const st = settings.value;
  const [flash, setFlash] = useState('');
  useEffect(() => {
    if (!s || prevSpot.value == null || prevSpot.value === s.price) return;
    setFlash(s.price > prevSpot.value ? 'flash-up' : 'flash-down');
    const id = setTimeout(() => setFlash(''), 900);
    return () => clearTimeout(id);
  }, [s?.time]);

  const sameFeed = !sources.value.spot || !sources.value.candles || sources.value.spot === sources.value.candles;
  const h = hourly.value.slice(-24).map((c) => c.close);
  if (s && sameFeed && h.length) h[h.length - 1] = s.price;
  const open = marketOpen();
  return (
    <section class="card hero">
      <div class="hero-top">
        <span class="muted">{t('home.goldPrice')} · {unitLabel()}</span>
        <span class={`live ${open ? '' : 'closed'}`}>
          <i />
          {open ? t('home.live') : t('home.marketClosed')}
        </span>
      </div>
      <Segmented<Karat> small value={st.karat} options={KARATS.slice(0, 4).map((k) => ({ value: k.k, label: `${k.k}K` }))} onChange={(k) => updateSettings({ karat: k })} />
      <div class={`hero-price ${flash}`}>{s ? money(toDisplay(s.price)) : <span class="skeleton" style={{ width: '60%' }} />}</div>
      <div class="hero-sub">
        <Change value={a?.stats.change1d} big />
        <span class="muted">
          {a ? t('home.today', { amount: `${toDisplay(a.stats.price - a.stats.prevClose) >= 0 ? '+' : ''}${money(toDisplay(a.stats.price - a.stats.prevClose))}` }) : ''}
        </span>
      </div>
      <Sparkline values={h.map((x) => toDisplay(x))} height={70} />
      {a && (
        <div class="range-bar">
          <span>{t('home.low', { amount: money(toDisplay(a.stats.dayLow)) })}</span>
          <div class="range-track">
            <i style={{ insetInlineStart: `${((a.stats.price - a.stats.dayLow) / (a.stats.dayHigh - a.stats.dayLow || 1)) * 100}%` }} />
          </div>
          <span>{t('home.high', { amount: money(toDisplay(a.stats.dayHigh)) })}</span>
        </div>
      )}
      <div class="hero-foot muted">
        {s ? t('home.updated', { time: timeAgo(s.time, Date.now(), st.lang), source: sources.value.spot ?? s.source }) : status.value.error ? t('home.loadError') : t('home.loading')}
        {!open && t('home.weekendPause')}
      </div>
    </section>
  );
}

function AdviceCard() {
  const a = analysis.value;
  const barWidth = a ? (a.confidenceLevel === 'high' ? '100%' : a.confidenceLevel === 'medium' ? '66%' : '33%') : '0%';
  return (
    <Card title={t('home.whatToDo')} right={<a href="#/advice" class="link">{t('home.details')}</a>}>
      {a ? (
        <a href="#/advice" class="advice-mini">
          <Gauge score={a.score} size={200} />
          <div class="advice-text">
            <div class="advice-head" style={{ color: ACTION_COLORS[a.action] }}>{a.headline}</div>
            <p>{a.summary}</p>
            <div class="conf">
              {t('home.signalStrength')} <b>{t(`conf.${a.confidenceLevel}`)}</b>
              <div class="conf-bar"><i style={{ width: barWidth }} /></div>
            </div>
          </div>
        </a>
      ) : (
        <div class="skeleton" style={{ height: '120px' }} />
      )}
    </Card>
  );
}

function KaratTable() {
  const s = spot.value;
  const st = settings.value;
  const a = analysis.value;
  const ut = UNIT_TEXT[st.lang] ?? UNIT_TEXT.en;
  const notes = KARAT_NOTES[st.lang] ?? KARAT_NOTES.en;
  return (
    <Card
      title={t('home.pricesPer', { perUnit: ut[st.unit].per })}
      right={<Segmented<Unit> small value={st.unit} options={(['gram', 'ounce', 'tola'] as Unit[]).map((u) => ({ value: u, label: ut[u].short }))} onChange={(u) => updateSettings({ unit: u })} />}
    >
      <table class="ktable">
        <tbody>
          {KARATS.map((k) => (
            <tr class={k.k === st.karat ? 'sel' : ''} onClick={() => updateSettings({ karat: k.k })}>
              <td>
                <span class="kbadge">{k.k}K</span>
                <span class="muted small">{notes[k.k]}</span>
              </td>
              <td class="num">{s ? money(toDisplay(s.price, k.k)) : '—'}</td>
              <td class="num"><Change value={a?.stats.change1d} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function Performance() {
  const a = analysis.value;
  const perf = performance.value;
  const items: [string, number | null | undefined][] = [
    [t('home.perf.today'), perf.change1d],
    [t('home.perf.1w'), perf.change1w],
    [t('home.perf.1m'), perf.change1m],
    [t('home.perf.1y'), perf.change1y],
  ];
  return (
    <Card title={t('home.performance')}>
      <div class="tiles">
        {items.map(([l, v]) => (
          <div class="tile">
            <span class="muted small">{l}</span>
            <Change value={v} />
          </div>
        ))}
      </div>
      {a && (
        <div class="tiles tiles-2">
          <div class="tile"><span class="muted small">{t('home.low52')}</span><b>{money(toDisplay(a.stats.low52))}</b></div>
          <div class="tile"><span class="muted small">{t('home.high52')}</span><b>{money(toDisplay(a.stats.high52))}</b></div>
        </div>
      )}
    </Card>
  );
}

function Calculator() {
  const [weightRaw, setWeightRaw] = useState('10');
  const [k, setK] = useState<Karat>(21);
  const [u, setU] = useState<Unit>('gram');
  const [makingRaw, setMakingRaw] = useState('0');
  const [makingMode, setMakingMode] = useState<MakingMode>('per-unit');
  const [includeVat, setIncludeVat] = useState(true);
  const s = spot.value;
  const st = settings.value;
  const ut = UNIT_TEXT[st.lang] ?? UNIT_TEXT.en;
  const weight = parseFloat(weightRaw);
  const making = parseFloat(makingRaw);
  const breakdown = calculateShopPrice({
    usdPerOz: s ? s.price : 0,
    rate: rate.value,
    weight: isFinite(weight) ? weight : 0,
    unit: u,
    karat: k,
    making: isFinite(making) ? making : 0,
    makingMode,
    includeVat,
  });
  return (
    <Card title={t('home.calc.title')}>
      <div class="calc">
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={weightRaw}
          onInput={(e) => setWeightRaw((e.target as HTMLInputElement).value)}
          aria-label={t('home.calc.weight')}
        />
        <select value={u} onChange={(e) => setU((e.target as HTMLSelectElement).value as Unit)} aria-label={t('home.calc.unit')}>
          {(Object.keys(UNITS) as Unit[]).map((x) => <option value={x}>{ut[x].label}</option>)}
        </select>
        <select value={k} onChange={(e) => setK(Number((e.target as HTMLSelectElement).value) as Karat)} aria-label={t('home.calc.karat')}>
          {KARATS.map((x) => <option value={x.k}>{x.k}K</option>)}
        </select>
      </div>
      <div class="calc-making">
        <label class="muted small" for="calc-making-input">{t('home.calc.making')}</label>
        <div class="calc-making-row">
          <input
            id="calc-making-input"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            placeholder="0"
            value={makingRaw}
            onInput={(e) => setMakingRaw((e.target as HTMLInputElement).value)}
            aria-label={t('home.calc.making')}
          />
          <select value={makingMode} onChange={(e) => setMakingMode((e.target as HTMLSelectElement).value as MakingMode)} aria-label={t('home.calc.making')}>
            <option value="per-unit">{t('home.calc.makingPerUnit', { currency: st.currency, unit: ut[u].short })}</option>
            <option value="percent">{t('home.calc.makingPct')}</option>
          </select>
        </div>
      </div>
      <Toggle label={t('home.calc.vatToggle')} checked={includeVat} onChange={setIncludeVat} />
      <div class="calc-breakdown">
        <div class="calc-line">
          <span class="muted">{t('home.calc.marketValue')}</span>
          <span>{money(breakdown.metalValue)}</span>
        </div>
        <div class="calc-line">
          <span class="muted">{t('home.calc.makingLine')}</span>
          <span>+{money(breakdown.makingTotal)}</span>
        </div>
        {includeVat && (
          <div class="calc-line">
            <span class="muted">{t('home.calc.vatLine')}</span>
            <span>+{money(breakdown.vatAmount)}</span>
          </div>
        )}
      </div>
      <div class="calc-result">
        <span class="muted">{t('home.calc.shopTotal')}</span>
        <b>{money(breakdown.total)}</b>
      </div>
      <p class="muted small">{t('home.calc.note')}</p>
    </Card>
  );
}

function ZakatCard() {
  const s = spot.value;
  const st = settings.value;
  const sarRate = rates.value.SAR ?? FALLBACK_RATES.SAR;
  const sarPerGram = s ? sarPerGram24kFromSpot(s.price, sarRate) : 0;
  const hasLivePrice = Boolean(s && sarPerGram > 0);
  const nisabSar = hasLivePrice ? formatMoney(NISAB_GRAMS * sarPerGram, 'SAR', false, st.lang) : '—';
  return (
    <Card title={t('home.zakat.title')} right={<a href="#/zakat" class="link">{t('home.details')}</a>}>
      <p class="muted small zakat-home-desc">{t('home.zakat.desc')}</p>
      <div class="kv zakat-home-kv">
        <span>{t('home.zakat.nisabLabel')}</span>
        <b>{nisabSar}</b>
      </div>
      <a href="#/zakat" class="btn btn-ghost zakat-home-cta">
        <Icon name="zakat" size={18} />
        <span>{t('home.zakat.cta')}</span>
      </a>
    </Card>
  );
}

export function Home() {
  return (
    <div class="grid">
      <div class="col">
        <HeroPrice />
        <AdviceCard />
        <ZakatCard />
      </div>
      <div class="col">
        <KaratTable />
        <Performance />
        <Calculator />
      </div>
    </div>
  );
}
