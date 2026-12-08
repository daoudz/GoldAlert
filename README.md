<div align="center">
  <img src="public/logo.svg" width="88" height="88" alt="GoldAlert Logo" />
  <h1>GoldAlert</h1>
  <p><strong>Live Gold Prices · Plain-English Buy/Sell Recommendations · 7-Day Forecast · Price Alerts · Gold Zakat Calculator</strong></p>
  <p>
    <a href="https://goldalert.live"><strong>🌐 Open Live Web & Mobile App (goldalert.live)</strong></a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Version-v1.2.0-f0b90b?style=flat-square" alt="Version v1.2.0" />
    <img src="https://img.shields.io/badge/Languages-English%20%7C%20%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9%20%7C%20Fran%C3%A7ais%20%7C%20%D8%A7%D8%B1%D8%AF%D9%88-3b82f6?style=flat-square" alt="Languages" />
    <img src="https://img.shields.io/badge/Platform-Web%20%7C%20iOS%20%7C%20Android%20(PWA)-f0b90b?style=flat-square" alt="Platform" />
    <img src="https://img.shields.io/badge/Hosted%20on-GitHub%20Pages-0ecb81?style=flat-square" alt="GitHub Pages" />
    <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="License" />
    <img src="https://img.shields.io/badge/%C2%A9%202026-90studio-eaecef?style=flat-square" alt="90studio" />
  </p>
</div>

---

**GoldAlert (`v1.2.0`)** is a fast, portable **Progressive Web App (PWA)** built by **90studio** for everyday gold buyers, savers, and investors. It tracks live international gold prices in **27 currencies**, supports **4 languages (`English`, `العربية`, `Français`, `اردو`)** with full RTL layout support, converts across every **karat (`24K`, `22K`, `21K`, `18K`, `14K`)** and **weight unit (`Gram`, `Ounce`, `Tola`, `Kilogram`)**, calculates **Gold Zakat (`85g` nisab & `2.5%` in SAR/grams)** across saved multi-row holdings, predicts the **7-day price trend**, highlights the **best time to buy**, and sends notifications on big daily moves or when your target price is reached.

---

## 🌍 Supported Languages (`v1.2.0`)

| Language | Native Name | Direction | Coverage |
| :--- | :--- | :---: | :--- |
| 🇬🇧 **English** | `English` | LTR | Full UI, plain-language buy/sell advice, Zakat calculator, charts & notifications |
| 🇸🇦 **Arabic** | `العربية` | RTL | Full UI, Arabic technical analysis explanations, Zakat calculator (`حاسبة الزكاة`), localized units & notifications |
| 🇫🇷 **French** | `Français` | LTR | Full UI, French technical analysis explanations, Zakat calculator, localized units & notifications |
| 🇵🇰 **Urdu** | `اردو` | RTL | Full UI, Urdu technical analysis explanations, Zakat calculator, localized units (`تولہ` / `گرام`) & notifications |

- **Auto-Detection:** Automatically selects your browser/device language on first visit.
- **Instant Switching:** Switch languages anytime from the top header pill (`🇬🇧 English`, `🇸🇦 العربية`, `🇫🇷 Français`, `🇵🇰 اردو`) or under **Settings → Display → Language**.

---

## 📸 Screenshots

### Desktop Dashboard & Buy/Sell Advice
| Home Dashboard (Live Prices & Calculator) | Plain-English Buy/Sell Advice & Forecast |
| :---: | :---: |
| ![Home Dashboard](docs/screenshots/home.png) | ![Buy/Sell Advice](docs/screenshots/advice.png) |

### Interactive Chart & Price Alerts
| Interactive Chart + 7-Day Forecast Band | Price Targets & 24/7 Phone Push Setup |
| :---: | :---: |
| ![Interactive Chart](docs/screenshots/chart.png) | ![Alerts & Notifications](docs/screenshots/alerts.png) |

### Mobile App View (iOS & Android PWA)
<div align="center">
  <img src="docs/screenshots/mobile.png" width="320" alt="Mobile App View" />
</div>

---

## 📖 Usage Guide (For Non-Professionals)

### 1. Check Live Gold Prices & Your Gold's Value (`Home` Tab)
1. **Pick your Language & Currency:** Use the language pill (`🇬🇧 English`, `🇸🇦 العربية`, `🇫🇷 Français`, `🇵🇰 اردو`) and currency pill (`🇺🇸 USD`, `🇪🇺 EUR`, `🇬🇧 GBP`, `🇸🇦 SAR`, `🇦🇪 AED`, `🇰🇼 KWD`, `🇪🇬 EGP`, `🇹🇷 TRY`, `🇮🇳 INR`, `🇵🇰 PKR`, and 17 more) in the top header.
2. **Switch Karat & Weight Unit:** Tap `24K`, `22K`, `21K`, or `18K` on the main price card, or switch between **Gram (`g`)**, **Ounce (`oz`)**, and **Tola** in the prices table.
3. **Calculate Your Gold's Worth & Shop Price:** Under **"How much is my gold worth?"**, enter the weight, unit, karat, and an optional **making charge / premium** (per unit or `%`), with **15% VAT** included by default, to see both the pure melt value and estimated retail shop price.
4. **Open Gold Zakat Calculator:** Tap the **Zakat Calculator** card (`#/zakat`) on the Home screen (or the **Zakat** tab in the bottom navigation bar) to calculate Zakat across your saved gold holdings.

### 2. Know Whether to Buy, Wait, or Sell (`Advice` Tab)
You don't need to read complex trading charts—open the **Advice** tab for a simple summary:
- **The Signal Gauge (`SELL` ↔ `WAIT` ↔ `BUY`):** Combines 5 market checks into a single recommendation along with a **Signal Strength (`Low` / `Medium` / `High`)** indicator.
- **"Why? (in plain words)":** Explains each of the 5 factors with a simple 👍 (favours buying), 👎 (favours waiting/selling), or ➖ (neutral):
  1. **Long-Term & Medium-Term Trend (35%):** Compares the 50-day average against the 200-day average and price against the 50-day average.
  2. **Price vs. 20-Day & 50-Day Range (25%):** Identifies dips in uptrends and stretched rallies above the 50-day average (never calling gold expensive below its 50-day average; short bounces in downtrends show *"Downtrend, short bounce, wait"*).
  3. **Buying/Selling Pressure — RSI (15%):** Detects oversold zones (`<30`) and overbought spikes above the 50-day trend (`>70`).
  4. **Short-Term Momentum — MACD (15%):** Spots when upward or downward momentum is accelerating.
  5. **7-Day Forecast (10%):** Projects the next 7 days using damped Holt linear exponential smoothing with an **80% confidence band** (shown as *flat* whenever the projected move is within 1 daily $\sigma$).
- **Smart Price Targets:** Shows a suggested **Good price to BUY** (always below current price) and **Good price to SELL** (always above current price, or *Target reached* when passed)—click **🔔 Alert me** next to either one to create a price alert in one tap.
- **Best Time to Buy:** Displays which **day of the week (UTC)** has historically been cheapest over the past year (and **hour of the day in UTC** when at least 12 weeks of hourly history are available).

### 3. Explore the Interactive Chart (`Chart` Tab)
- Switch between **Line** and **Candles** and choose a timeframe: `1D` (Today), `1W` (Week), `1M` (Month), `3M` (3 Months), `1Y` (Year), or `ALL`.
- Use **Chart tools** to toggle:
  - **7-day forecast** (dashed gold projection line + 80% high/low range)
  - **Moving averages** (20-day and 50-day trend lines)
  - **Normal price range** (Bollinger bands)

### 4. Turn On Price & Signal Notifications (`Alerts` Tab)
- **Browser / Installed App Notifications:** Click **Turn on notifications** to receive alerts whenever:
  - The recommendation switches to **Buy** or **Sell**
  - Gold moves by more than your chosen daily percentage (e.g., `≥ 1% in a day`)
  - Gold crosses any of your custom **Drops below / Rises above** price targets
- **24/7 Phone Push (Even When the App is Closed):**
  1. Install the free **ntfy** app on [Android](https://play.google.com/store/apps/details?id=io.heckel.ntfy) or [iPhone](https://apps.apple.com/app/ntfy/id1625396347).
  2. In GoldAlert's **Alerts** tab, click **Generate** to create a secret topic name (e.g., `goldalert-x7k2p9`) and subscribe to that topic in the ntfy app.
  3. In your GitHub repository, open **Settings → Secrets and variables → Actions** and add a repository secret named `NTFY_TOPIC` with that topic name (and optional variables such as `ALERT_CURRENCY`, `ALERT_UNIT`, `ALERT_KARAT`, and `ALERT_LANG` set to `en`, `ar`, `fr`, or `ur`).
  4. The scheduled workflow [`.github/workflows/alerts.yml`](.github/workflows/alerts.yml) checks live gold prices every 30 minutes and pushes alerts straight to your phone.

### 5. Calculate Gold Zakat (`Zakat` Tab)
- **Reachable Anywhere:** Open the **Zakat** screen (`#/zakat`) from the bottom/top navigation bar or directly from the **Zakat Calculator** card on the Home screen.
- **Multi-Row Holdings & Persistence:** Add one row per gold holding with **grams** and **karat (`24K`, `22K`, `21K`, `18K`)**; entries are saved automatically in `localStorage` so they persist between visits.
- **Purity Conversion & Live Nisab Check:** Converts every holding to its pure 24K gold equivalent (`24K = 1.0`, `22K = 0.916`, `21K = 0.875`, `18K = 0.75`) and computes the **`85g` pure gold nisab threshold** using the live **SAR 24K** gold price (showing the live SAR price, karat used, and **"last updated"** timestamp from the app's price store).
- **Clear Above / Below Nisab Summary:**
  - **At or above `85g` pure gold (`>= 85g`):** Displays total holdings value in SAR and **`2.5%` Zakat due** in both **SAR** and **equivalent pure grams**.
  - **Below `85g` pure gold (`< 85g`):** Clearly displays **"No zakat due"** along with the remaining pure grams needed to reach nisab.
- **Bilingual Note & Full Arabic RTL:** Includes an informational note in both **English and Arabic** (no external links) reminding users that Zakat is due after one full lunar year (*hawl*) of ownership above nisab and that the calculator is an estimate only, not a religious ruling—with full Arabic translations and RTL-correct layout.

---

## 📱 Install as a Mobile App (PWA)

- **Android (Chrome / Edge / Samsung Internet):** Open [https://goldalert.live](https://goldalert.live), go to the **Settings** tab, and tap **Install app** (or choose **Add to Home screen** from the browser menu).
- **iPhone / iPad (Safari):** Open [https://goldalert.live](https://goldalert.live) in Safari, tap the **Share** button, and select **Add to Home Screen**.

---

## 📊 2-Year Advice Engine Backtest

[`scripts/backtest.ts`](scripts/backtest.ts) replays `analyze()` strictly causally day-by-day on 2 full years (`730` evaluated days, with 200-day SMA warmup) of daily PAXG-USD data (`2024-12-01 → 2026-11-30`) and measures 7-day forward returns per signal against Buy & Hold:

| Signal | Samples | Hit Rate | Avg Next-7d Return | vs. Buy & Hold |
| :--- | ---: | ---: | ---: | ---: |
| `strong-buy` | 144 | 65.3% up | +0.90% | +0.52% |
| `buy` | 357 | 65.8% up | +0.88% | +0.50% |
| `hold` | 56 | 37.5% up | −0.10% | −0.48% |
| `sell` | 92 | 62.0% down | −0.54% | −0.92% |
| `strong-sell` | 81 | 56.8% down | −1.37% | −1.75% |
| **Buy & Hold (all days)** | **730** | **57.5% up** | **+0.38%** | **+0.00%** |
| **Long-on-Buy / Cash-on-Wait-Sell** | **730** | — | **+0.61%/wk (exposure 69%)** | **+0.35% risk-adj** |

- **Combined Buy (`501` days):** `+0.89%` avg next-7-day return vs. `+0.38%` Buy & Hold.
- **Combined Sell (`173` days):** `−0.92%` avg next-7-day return (`~60%` followed by a down week).
- Re-run anytime with `npm run backtest`.

---

## 🔍 Arabic SEO Landing Pages & Google Search Console

At build time (`npm run build`), [`scripts/prerender-seo.ts`](scripts/prerender-seo.ts) fetches the live PAXG-USD spot price and SAR rate and prerenders 10 RTL Arabic landing pages (`lang="ar"`, `dir="rtl"`) with inline critical CSS, Open Graph tags, `hreflang` links, canonical URLs, live client hydration, `sitemap.xml`, and `robots.txt`:

- **Arabic Saudi Hub:** `https://goldalert.live/ar/` — *سعر الذهب اليوم في السعودية*
- **Karat Pages:**
  - `https://goldalert.live/ar/saudi/24k/` — *سعر الذهب عيار 24 اليوم في السعودية*
  - `https://goldalert.live/ar/saudi/22k/` — *سعر الذهب عيار 22 اليوم في السعودية*
  - `https://goldalert.live/ar/saudi/21k/` — *سعر الذهب عيار 21 اليوم في السعودية*
  - `https://goldalert.live/ar/saudi/18k/` — *سعر الذهب عيار 18 اليوم في السعودية*
- **Saudi City Pages:**
  - `https://goldalert.live/ar/saudi/riyadh/` — *سعر الذهب اليوم في الرياض*
  - `https://goldalert.live/ar/saudi/jeddah/` — *سعر الذهب اليوم في جدة*
  - `https://goldalert.live/ar/saudi/dammam/` — *سعر الذهب اليوم في الدمام*
  - `https://goldalert.live/ar/saudi/makkah/` — *سعر الذهب اليوم في مكة المكرمة*
  - `https://goldalert.live/ar/saudi/madinah/` — *سعر الذهب اليوم في المدينة المنورة*
- **Crawl Files:** `https://goldalert.live/sitemap.xml` and `https://goldalert.live/robots.txt`

### Google Search Console Setup
1. Add `goldalert.live` to Google Search Console as a **Domain** property.
2. Verify ownership with the TXT record Search Console gives you, added in Hostinger's DNS editor for `goldalert.live`.
3. Submit `https://goldalert.live/sitemap.xml` as the sitemap.

---

## 🌐 Hosting on Hostinger

GitHub Actions builds the static `dist/` bundle (including hourly prerendered SAR prices and SEO pages) and pushes only the built root files to the `hostinger` branch via `.github/workflows/deploy.yml`:

- **Git Auto-Deploy (hPanel → Advanced → Git):** Connect `daoudz/GoldAlert` on branch `hostinger`, deploy into `public_html`, and enable auto-deploy on push so every build publishes straight to `https://goldalert.live`.
- **Reliable Scheduling via Hostinger Cron Jobs:** Because GitHub Actions `schedule:` crons are throttled on public repositories, two PHP CLI scripts in [`hostinger/`](hostinger/) trigger `workflow_dispatch` reliably from Hostinger:
  - [`hostinger/dispatch-deploy.php`](hostinger/dispatch-deploy.php) (`7 * * * *` UTC) — hourly site rebuild & prerender.
  - [`hostinger/dispatch-alerts.php`](hostinger/dispatch-alerts.php) (`*/30 * * * *` UTC) — 30-minute gold price alert check (`ntfy.sh`).
- **Token Security:** Store the fine-grained GitHub PAT (`Actions: Read and write` for `daoudz/GoldAlert`) in `~/.github-dispatch-token` in your hosting home directory — **never inside `public_html`**, and upload both PHP scripts outside `public_html`.
- **Post-Migration Cleanup:** Once Hostinger is verified live on `https://goldalert.live`, remove the legacy GitHub Pages `deploy` job (`pages: write` / `id-token: write`) from `.github/workflows/deploy.yml` and disable GitHub Pages in repo settings.

---

## 🛠️ Tech Stack & Local Development

- **UI:** [Preact](https://preactjs.com/) + [`@preact/signals`](https://github.com/preactjs/signals) + TypeScript + Vite
- **Charts:** TradingView [`lightweight-charts`](https://github.com/tradingview/lightweight-charts) + custom SVG gauges & forecast fans
- **Offline & Background Sync:** `vite-plugin-pwa` (Workbox `injectManifest` Service Worker + `idb-keyval`)
- **Live Data Sources (Single-Feed PAXG-USD, Keyless, CORS-Enabled, Parallel `Promise.any` 4s Timeout):** `Kraken` / `Coinbase` (`PAXG-USD` spot & OHLC candles preferred; `Binance` last fallback), `open.er-api.com` & `frankfurter.app` (FX rates)

```bash
# Install dependencies
npm install

# Start local development server
npm run dev

# Run unit tests, 2-year backtest & typecheck
npm test
npm run backtest
npm run typecheck

# Test live price + recommendation + alert engine in dry-run mode
npm run alerts:check

# Build production static bundle into dist/
npm run build
```

---

## 📄 Copyright & License

Copyright © 2026 **90studio**. All rights reserved.  
Released under the [MIT License](LICENSE).

> **Disclaimer:** GoldAlert is for informational and educational purposes only and does not constitute financial or investment advice.
