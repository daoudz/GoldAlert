import { useEffect, useState } from 'preact/hooks';
import { Card, Icon } from '../components/ui.tsx';
import { formatMoney, formatNumber, timeAgo } from '../lib/format.ts';
import { FALLBACK_RATES } from '../lib/units.ts';
import {
  NISAB_GRAMS,
  ZAKAT_KARATS,
  ZAKAT_PURITY,
  calculateZakat,
  createHolding,
  hasStoredHoldings,
  loadHoldings,
  sarPerGram24kFromSpot,
  saveHoldings,
  zakatStatusKey,
} from '../lib/zakat.ts';
import type { GoldHolding, ZakatKarat } from '../lib/zakat.ts';
import { rates, settings, sources, spot, status, t } from '../store.ts';

function useTick(ms: number) {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

interface HoldingsState {
  items: GoldHolding[];
  inputs: Record<string, string>;
  dirty: boolean;
}

function initialHoldingsState(): HoldingsState {
  const items = hasStoredHoldings() ? loadHoldings() : [createHolding(21, 0)];
  const inputs: Record<string, string> = {};
  for (const item of items) {
    inputs[item.id] = item.grams > 0 ? String(item.grams) : '';
  }
  return { items, inputs, dirty: false };
}

export function Zakat() {
  useTick(5000);
  const [{ items: holdings, inputs: rawInputs, dirty }, setHoldingsState] = useState(initialHoldingsState);

  useEffect(() => {
    if (dirty) {
      saveHoldings(holdings);
    }
  }, [holdings, dirty]);

  const s = spot.value;
  const st = settings.value;
  const sarRate = rates.value.SAR ?? FALLBACK_RATES.SAR;
  const sarPerGram = s ? sarPerGram24kFromSpot(s.price, sarRate) : 0;
  const hasLivePrice = Boolean(s && sarPerGram > 0);
  const summary = calculateZakat(holdings, hasLivePrice ? sarPerGram : 0);
  const statusKey = zakatStatusKey(summary);

  const handleAddRow = () => {
    setHoldingsState((prev) => {
      const created = createHolding(21, 0);
      return {
        items: [...prev.items, created],
        inputs: { ...prev.inputs, [created.id]: '' },
        dirty: true,
      };
    });
  };

  const handleRemoveRow = (id: string) => {
    setHoldingsState((prev) => {
      const nextInputs = { ...prev.inputs };
      delete nextInputs[id];
      return {
        items: prev.items.filter((item) => item.id !== id),
        inputs: nextInputs,
        dirty: true,
      };
    });
  };

  const handleGramsInput = (id: string, raw: string) => {
    const parsed = raw.trim() === '' ? 0 : Number(raw);
    const safeGrams = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    setHoldingsState((prev) => ({
      items: prev.items.map((item) => (item.id === id ? { ...item, grams: safeGrams } : item)),
      inputs: { ...prev.inputs, [id]: raw },
      dirty: true,
    }));
  };

  const handleGramsBlur = (id: string) => {
    setHoldingsState((prev) => {
      const current = prev.items.find((item) => item.id === id);
      const normalized = current && current.grams > 0 ? String(current.grams) : '';
      if (prev.inputs[id] === normalized) {
        return prev;
      }
      return {
        ...prev,
        inputs: { ...prev.inputs, [id]: normalized },
      };
    });
  };

  const handleKaratChange = (id: string, karat: ZakatKarat) => {
    setHoldingsState((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === id ? { ...item, karat } : item)),
      dirty: true,
    }));
  };

  const lastUpdatedText = s
    ? t('home.updated', { time: timeAgo(s.time, Date.now(), st.lang), source: sources.value.spot ?? s.source })
    : status.value.error
      ? t('home.loadError')
      : t('home.loading');

  const remainingGrams = Math.max(0, NISAB_GRAMS - summary.totalPureGrams);

  return (
    <div class="grid">
      <div class="col">
        <Card
          title={t('zakat.holdingsTitle')}
          right={
            <button type="button" class="btn btn-sm btn-primary" onClick={handleAddRow}>
              <Icon name="plus" size={16} />
              <span>{t('zakat.addRow')}</span>
            </button>
          }
        >
          {holdings.length === 0 ? (
            <div class="empty zakat-empty">
              <p class="small">{t('zakat.empty')}</p>
              <button type="button" class="btn btn-sm btn-primary" onClick={handleAddRow}>
                <Icon name="plus" size={16} />
                <span>{t('zakat.addRow')}</span>
              </button>
            </div>
          ) : (
            <div class="zakat-rows">
              {summary.holdings.map((row, index) => (
                <div class="zakat-row" key={row.id}>
                  <div class="zakat-row-inputs">
                    <label class="zakat-field">
                      <span class="muted small">{t('zakat.gramsLabel')}</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        placeholder={t('zakat.gramsPlaceholder')}
                        value={rawInputs[row.id] ?? (row.grams > 0 ? String(row.grams) : '')}
                        onInput={(e) => handleGramsInput(row.id, (e.target as HTMLInputElement).value)}
                        onBlur={() => handleGramsBlur(row.id)}
                        aria-label={`${t('zakat.gramsLabel')} #${index + 1}`}
                      />
                    </label>
                    <label class="zakat-field">
                      <span class="muted small">{t('zakat.karatLabel')}</span>
                      <select
                        value={row.karat}
                        onChange={(e) => handleKaratChange(row.id, Number((e.target as HTMLSelectElement).value) as ZakatKarat)}
                        aria-label={`${t('zakat.karatLabel')} #${index + 1}`}
                      >
                        {ZAKAT_KARATS.map((k) => (
                          <option key={k} value={k}>
                            {t('zakat.karatOption', { karat: k, pct: (ZAKAT_PURITY[k] * 100).toFixed(1).replace(/\.0$/, '') })}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      class="icon-btn zakat-del"
                      onClick={() => handleRemoveRow(row.id)}
                      aria-label={`${t('zakat.removeRow')} #${index + 1}`}
                    >
                      <Icon name="trash" size={18} />
                    </button>
                  </div>
                  <div class="zakat-row-meta small muted">
                    <span>{t('zakat.pureEq', { grams: formatNumber(row.pureGrams, 2, st.lang) })}</span>
                    <span>
                      {t('zakat.rowValue', {
                        value: hasLivePrice ? formatMoney(row.valueSar, 'SAR', false, st.lang) : '—',
                      })}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div class="zakat-totals">
            <div class="kv">
              <span>{t('zakat.totalWeight')}</span>
              <b>{t('zakat.gramsUnit', { grams: formatNumber(summary.totalGrams, 2, st.lang) })}</b>
              <span>{t('zakat.totalPure')}</span>
              <b>{t('zakat.gramsUnit', { grams: formatNumber(summary.totalPureGrams, 2, st.lang) })}</b>
            </div>
          </div>
        </Card>
      </div>

      <div class="col">
        <Card title={t('zakat.summaryTitle')}>
          <div class="zakat-meta">
            <div class="kv">
              <span>{t('zakat.livePrice')}</span>
              <b>{hasLivePrice ? formatMoney(sarPerGram, 'SAR', false, st.lang) : '—'}</b>
              <span>{t('zakat.karatUsed')}</span>
              <b>{t('zakat.karat24k')}</b>
            </div>
            <div class="zakat-updated muted small">{lastUpdatedText}</div>
          </div>

          <div class={`zakat-status ${summary.meetsNisab ? 'due' : 'nodue'}`}>
            <b>{t(statusKey)}</b>
          </div>

          <div class="kv">
            <span>{t('zakat.nisabThreshold')}</span>
            <b>{t('zakat.gramsUnit', { grams: formatNumber(NISAB_GRAMS, 0, st.lang) })}</b>
            <span>{t('zakat.nisabValue')}</span>
            <b>{hasLivePrice ? formatMoney(summary.nisabSar, 'SAR', false, st.lang) : '—'}</b>
            <span>{t('zakat.totalPure')}</span>
            <b>{t('zakat.gramsUnit', { grams: formatNumber(summary.totalPureGrams, 2, st.lang) })}</b>
            <span>{t('zakat.holdingsValue')}</span>
            <b>{hasLivePrice ? formatMoney(summary.totalValueSar, 'SAR', false, st.lang) : '—'}</b>
          </div>

          {summary.meetsNisab ? (
            <div class="zakat-result">
              <div class="calc-result">
                <span class="muted">{t('zakat.zakatDueSar')}</span>
                <b>{hasLivePrice ? formatMoney(summary.zakatDueSar, 'SAR', false, st.lang) : '—'}</b>
              </div>
              <div class="zakat-subresult">
                <span class="muted">{t('zakat.zakatDueGrams')}</span>
                <b>{t('zakat.gramsUnit', { grams: formatNumber(summary.zakatDuePureGrams, 3, st.lang) })}</b>
              </div>
            </div>
          ) : (
            <div class="zakat-nodue-box">
              <b>{t(statusKey)}</b>
              <div class="kv small">
                <span>{t('zakat.remainingToNisab')}</span>
                <b>{t('zakat.gramsUnit', { grams: formatNumber(remainingGrams, 2, st.lang) })}</b>
              </div>
            </div>
          )}

          {!hasLivePrice && <p class="muted small">{t('zakat.priceUnavailable')}</p>}

          <div class="disclaimer zakat-note">
            <Icon name="info" size={16} />
            <div class="zakat-note-body">
              <p dir="ltr">
                Zakat on gold is due after one full lunar year (hawl) of ownership above the nisab threshold (85 g of pure 24K gold). This calculator provides an estimate only and is not a religious ruling.
              </p>
              <p dir="rtl">
                تجب الزكاة في الذهب بعد مرور حول هجري كامل (سنة قمرية) على ملك النصاب (85 جراماً من الذهب الخالص عيار 24)، وهذه الحاسبة أداة تقديرية فقط وليست فتوى شرعية.
              </p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
