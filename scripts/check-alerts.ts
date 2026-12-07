/**
 * Phone push alerts via ntfy.sh — runs on a schedule in GitHub Actions (see .github/workflows/alerts.yml).
 * Node 22.18+/24 runs this TypeScript file directly (type stripping); no npm install needed.
 *
 * Env:
 *   NTFY_TOPIC (required)       ntfy topic to publish to
 *   NTFY_SERVER                 default https://ntfy.sh
 *   ALERT_CURRENCY / ALERT_UNIT / ALERT_KARAT   display prefs, default USD / ounce / 24
 *   ALERT_LANG                  en | ar | fr | ur (default en)
 *   BIG_MOVE_PCT                default 1.5
 *   SIGNALS                     "false" disables buy/sell change alerts
 *   ALERT_BELOW / ALERT_ABOVE   optional price targets in the display prefs above
 *   DAILY_SUMMARY_HOUR_UTC      hour (0-23) to send a daily summary; "off" or "" to disable. default 6
 *   APP_URL                     link opened when tapping the notification (default https://goldalert.live)
 *   STATE_FILE                  default .alert-state/state.json
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fetchFx, fetchMarketBundle } from '../src/lib/data.ts';
import { analyze, resolveTodayRef } from '../src/lib/analysis.ts';
import { evaluateAlerts, priceIn, describePrefs } from '../src/lib/alerts.ts';
import type { AlertMessage, AlertState } from '../src/lib/alerts.ts';
import type { DisplayPrefs, Karat, Lang, PriceTarget, Unit } from '../src/lib/types.ts';
import { convert, FALLBACK_RATES } from '../src/lib/units.ts';
import { formatMoney, formatPct } from '../src/lib/format.ts';

const env = process.env;
const topic = env.NTFY_TOPIC?.trim();
const server = (env.NTFY_SERVER || 'https://ntfy.sh').replace(/\/$/, '');
const stateFile = env.STATE_FILE || '.alert-state/state.json';
const appUrl = (env.APP_URL || 'https://goldalert.live').trim();
const dry = process.argv.includes('--dry-run');

const rawLang = (env.ALERT_LANG || 'en').trim().toLowerCase();
const lang: Lang = rawLang === 'ar' || rawLang === 'fr' || rawLang === 'ur' ? rawLang : 'en';
const display: DisplayPrefs = {
  lang,
  currency: (env.ALERT_CURRENCY || 'USD').trim().toUpperCase(),
  unit: ((env.ALERT_UNIT || 'ounce').trim().toLowerCase() as Unit),
  karat: (Number(env.ALERT_KARAT || 24) as Karat),
};

function readState(): AlertState {
  try {
    return JSON.parse(readFileSync(stateFile, 'utf8'));
  } catch {
    return {};
  }
}

async function publish(m: AlertMessage) {
  console.log(`→ [${m.kind}] ${m.title} — ${m.body}`);
  if (dry || !topic) return;
  const res = await fetch(`${server}/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      topic,
      title: m.title,
      message: m.body,
      priority: m.priority,
      tags: ['coin'],
      click: appUrl,
    }),
  });
  if (!res.ok) throw new Error(`ntfy error ${res.status}: ${await res.text()}`);
}

async function main() {
  if (!topic && !dry) {
    console.log('NTFY_TOPIC secret is not set — skipping. Add it in Settings → Secrets and variables → Actions.');
    return;
  }
  const [bundle, fx] = await Promise.all([
    fetchMarketBundle(500, 500),
    fetchFx().catch(() => ({ rates: FALLBACK_RATES, source: 'fallback' })),
  ]);
  const { spot, daily, hourly, source } = bundle;
  const rates = { ...FALLBACK_RATES, ...fx.rates };
  const fmt = (x: number) => formatMoney(convert(x, rates[display.currency] ?? 1, display.unit, display.karat), display.currency, false, lang);
  const now = Date.now();
  const a = analyze({ daily, hourly, price: spot.price, now, priceSource: spot.source, candleSource: source, fmt, lang });
  const ref = resolveTodayRef(daily, now)!;
  const prevClose = ref.prevClose;
  const candleClose = ref.candleClose;

  const targets: PriceTarget[] = [];
  for (const [dir, v] of [['below', env.ALERT_BELOW], ['above', env.ALERT_ABOVE]] as const) {
    const n = Number(v);
    if (v && n > 0) targets.push({ id: `env-${dir}-${n}`, direction: dir, price: n, ...display, createdAt: 0 });
  }

  const prev = readState();
  const bigMovePct = env.BIG_MOVE_PCT !== undefined && env.BIG_MOVE_PCT.trim() !== '' ? Number(env.BIG_MOVE_PCT) : 1.5;
  const { messages, state } = evaluateAlerts(
    {
      price: spot.price,
      prevClose,
      candleClose,
      priceSource: spot.source,
      candleSource: source,
      rates,
      now,
      action: a?.action,
      headline: a?.headline,
      summary: a?.summary,
    },
    { enabled: true, bigMovePct, signals: env.SIGNALS !== 'false', targets },
    display,
    prev,
  );

  // daily summary
  const rawHour = env.DAILY_SUMMARY_HOUR_UTC === undefined ? '6' : env.DAILY_SUMMARY_HOUR_UTC.trim().toLowerCase();
  const summaryDisabled = rawHour === '' || rawHour === 'off' || rawHour === 'false' || rawHour === 'none';
  const summaryHour = Number(rawHour);
  const today = new Date().toISOString().slice(0, 10);
  if (!summaryDisabled && isFinite(summaryHour) && new Date().getUTCHours() >= summaryHour && state.summaryDay !== today) {
    const shown = priceIn(spot.price, rates, display);
    const priceStr = formatMoney(shown, display.currency, false, lang);
    const prefsStr = describePrefs(display, lang);
    const chg1d = formatPct(a ? a.stats.change1d : spot.price / prevClose - 1);
    const chg7d = a ? formatPct(a.stats.change7d) : '';
    const title =
      lang === 'ar'
        ? `☀️ الذهب اليوم: ${priceStr}`
        : lang === 'fr'
          ? `☀️ L'or aujourd'hui : ${priceStr}`
          : lang === 'ur'
            ? `☀️ آج سونے کی قیمت: ${priceStr}`
            : `☀️ Gold today: ${priceStr}`;
    const body =
      lang === 'ar'
        ? `${prefsStr} · ${chg1d} اليوم${a ? ` · ${chg7d} هذا الأسبوع. النصيحة: ${a.headline}.` : ''}`
        : lang === 'fr'
          ? `${prefsStr} · ${chg1d} aujourd'hui${a ? ` · ${chg7d} cette semaine. Conseil : ${a.headline}.` : ''}`
          : lang === 'ur'
            ? `${prefsStr} · آج ${chg1d}${a ? ` · اس ہفتے ${chg7d}۔ مشورہ: ${a.headline}۔` : ''}`
            : `${prefsStr} · ${chg1d} today${a ? ` · ${chg7d} this week. Advice: ${a.headline}.` : ''}`;
    messages.push({
      kind: 'summary',
      tag: 'summary',
      priority: 3,
      title,
      body,
    });
    state.summaryDay = today;
  }

  console.log(`Spot $${spot.price.toFixed(2)}/oz (${spot.source}), history ${source}, advice: ${a?.action ?? 'n/a'} (${a?.score ?? '-'}) — ${a?.headline ?? ''}`);
  for (const m of messages) await publish(m);
  if (!messages.length) console.log('No alerts this time.');

  mkdirSync(dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, JSON.stringify(state, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
