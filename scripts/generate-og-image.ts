/**
 * Generates 1200x630 Open Graph / Twitter share images at:
 *   - public/og-image.png    (English-first with bilingual SAR tagline)
 *   - public/og-image-ar.png (Arabic-first for /ar/ pages)
 *
 * Run with: node scripts/generate-og-image.ts
 */
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

const PUBLIC_DIR = resolve(process.cwd(), 'public');

const WIDTH = 1200;
const HEIGHT = 630;
const MAX_BYTES = 300 * 1024;

function buildGoldEmblemSvg(cx: number, cy: number): string {
  // Stylized gold bar stack, coin accent, and subtle upward trend chart
  return `
  <g transform="translate(${cx}, ${cy})">
    <defs>
      <radialGradient id="coinGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#f0b90b" stop-opacity="0.28" />
        <stop offset="100%" stop-color="#f0b90b" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="barFace" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fff0b3" />
        <stop offset="45%" stop-color="#f0b90b" />
        <stop offset="100%" stop-color="#b8860b" />
      </linearGradient>
      <linearGradient id="barTop" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#fff5cc" />
        <stop offset="100%" stop-color="#f5c842" />
      </linearGradient>
      <linearGradient id="coinRim" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#ffe58f" />
        <stop offset="50%" stop-color="#f0b90b" />
        <stop offset="100%" stop-color="#9a6f00" />
      </linearGradient>
    </defs>

    <!-- Glow halo -->
    <circle cx="0" cy="0" r="195" fill="url(#coinGlow)" />

    <!-- Outer dark glass frame -->
    <rect x="-168" y="-168" width="336" height="336" rx="56" fill="#12161c" stroke="#2b3139" stroke-width="2" />
    <rect x="-156" y="-156" width="312" height="312" rx="46" fill="#161a1f" stroke="#f0b90b" stroke-opacity="0.24" stroke-width="1.5" />

    <!-- Gold coin accent (top-left) -->
    <circle cx="-78" cy="-76" r="40" fill="url(#coinRim)" />
    <circle cx="-78" cy="-76" r="31" fill="none" stroke="#fff3c4" stroke-opacity="0.65" stroke-width="2" />
    <text x="-78" y="-68" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="22" font-weight="800" fill="#1e2329">24K</text>

    <!-- Green trend line (top-right) -->
    <path d="M -22 -52 L 24 -76 L 56 -56 L 116 -108" fill="none" stroke="#0ecb81" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M 88 -108 L 116 -108 L 116 -80" fill="none" stroke="#0ecb81" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" />

    <!-- Upper gold bar -->
    <path d="M -78 16 L 78 16 L 100 66 L -100 66 Z" fill="url(#barFace)" />
    <path d="M -68 24 L 68 24 L 78 40 L -78 40 Z" fill="url(#barTop)" opacity="0.55" />

    <!-- Lower wider gold bar -->
    <path d="M -112 78 L 112 78 L 136 132 L -136 132 Z" fill="url(#barFace)" />
    <path d="M -100 86 L 100 86 L 112 104 L -112 104 Z" fill="url(#barTop)" opacity="0.55" />
    <text x="0" y="118" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="20" font-weight="800" letter-spacing="2" fill="#1e2329">999.9 FINE GOLD</text>
  </g>`;
}

function buildEnglishOgSvg(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <radialGradient id="bgGlow" cx="78%" cy="30%" r="65%">
      <stop offset="0%" stop-color="#f0b90b" stop-opacity="0.18" />
      <stop offset="55%" stop-color="#0b0e11" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="bgGlow2" cx="15%" cy="88%" r="45%">
      <stop offset="0%" stop-color="#0ecb81" stop-opacity="0.10" />
      <stop offset="100%" stop-color="#0b0e11" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="accentLine" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#f0b90b" />
      <stop offset="100%" stop-color="#ffe08a" stop-opacity="0.2" />
    </linearGradient>
  </defs>

  <!-- Background -->
  <rect width="${WIDTH}" height="${HEIGHT}" fill="#0b0e11" />
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bgGlow)" />
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bgGlow2)" />

  <!-- Subtle outer border -->
  <rect x="24" y="24" width="1152" height="582" rx="32" fill="none" stroke="#2b3139" stroke-width="2" />
  <rect x="76" y="24" width="1048" height="4" rx="2" fill="url(#accentLine)" opacity="0.85" />

  <!-- Live pill -->
  <g transform="translate(76, 86)">
    <rect x="0" y="0" width="218" height="40" rx="20" fill="#122721" stroke="#0ecb81" stroke-opacity="0.45" stroke-width="1.5" />
    <circle cx="24" cy="20" r="6" fill="#0ecb81" />
    <text x="42" y="26" font-family="Segoe UI, Arial, sans-serif" font-size="18" font-weight="700" fill="#0ecb81" letter-spacing="0.8">GOLDALERT.LIVE</text>
  </g>

  <!-- Brand title -->
  <text x="76" y="222" font-family="Segoe UI, Arial, sans-serif" font-size="88" font-weight="800" fill="#eaecef" letter-spacing="-1">Gold<tspan fill="#f0b90b">Alert</tspan></text>

  <!-- Accent divider -->
  <rect x="76" y="248" width="140" height="5" rx="2.5" fill="#f0b90b" />

  <!-- Primary English tagline -->
  <text x="76" y="324" font-family="Segoe UI, Arial, sans-serif" font-size="44" font-weight="700" fill="#eaecef">Live gold prices in SAR</text>

  <!-- Arabic companion tagline (with direction=rtl, text-anchor=end places the visual left edge at x=76) -->
  <text x="76" y="394" text-anchor="end" font-family="Segoe UI, Tahoma, Arial, sans-serif" font-size="42" font-weight="700" fill="#f0b90b" direction="rtl" unicode-bidi="embed">أسعار الذهب بالريال</text>

  <!-- Feature pills -->
  <g transform="translate(76, 466)" font-family="Segoe UI, Arial, sans-serif" font-size="20" font-weight="700">
    <rect x="0" y="0" width="214" height="48" rx="14" fill="#161a1f" stroke="#2b3139" stroke-width="1.5" />
    <text x="107" y="31" text-anchor="middle" fill="#eaecef">24K · 22K · 21K · 18K</text>

    <rect x="230" y="0" width="184" height="48" rx="14" fill="#161a1f" stroke="#2b3139" stroke-width="1.5" />
    <text x="322" y="31" text-anchor="middle" fill="#b7bdc6">Zakat Calculator</text>

    <rect x="430" y="0" width="176" height="48" rx="14" fill="#161a1f" stroke="#2b3139" stroke-width="1.5" />
    <text x="518" y="31" text-anchor="middle" fill="#b7bdc6">Advice &amp; Alerts</text>
  </g>

  <!-- Right gold emblem -->
  ${buildGoldEmblemSvg(940, 315)}
</svg>`;
}

function buildArabicOgSvg(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <radialGradient id="bgGlowAr" cx="22%" cy="30%" r="65%">
      <stop offset="0%" stop-color="#f0b90b" stop-opacity="0.18" />
      <stop offset="55%" stop-color="#0b0e11" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="bgGlowAr2" cx="85%" cy="88%" r="45%">
      <stop offset="0%" stop-color="#0ecb81" stop-opacity="0.10" />
      <stop offset="100%" stop-color="#0b0e11" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="accentLineAr" x1="100%" y1="0%" x2="0%" y2="0%">
      <stop offset="0%" stop-color="#f0b90b" />
      <stop offset="100%" stop-color="#ffe08a" stop-opacity="0.2" />
    </linearGradient>
  </defs>

  <!-- Background -->
  <rect width="${WIDTH}" height="${HEIGHT}" fill="#0b0e11" />
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bgGlowAr)" />
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bgGlowAr2)" />

  <!-- Subtle outer border -->
  <rect x="24" y="24" width="1152" height="582" rx="32" fill="none" stroke="#2b3139" stroke-width="2" />
  <rect x="76" y="24" width="1048" height="4" rx="2" fill="url(#accentLineAr)" opacity="0.85" />

  <!-- Left gold emblem -->
  ${buildGoldEmblemSvg(260, 315)}

  <!-- Right-aligned Arabic header -->
  <g transform="translate(888, 86)">
    <rect x="0" y="0" width="236" height="40" rx="20" fill="#122721" stroke="#0ecb81" stroke-opacity="0.45" stroke-width="1.5" />
    <circle cx="24" cy="20" r="6" fill="#0ecb81" />
    <text x="42" y="26" font-family="Segoe UI, Arial, sans-serif" font-size="18" font-weight="700" fill="#0ecb81" letter-spacing="0.8">GOLDALERT.LIVE</text>
  </g>

  <text x="1124" y="216" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="64" font-weight="800" fill="#eaecef">Gold<tspan fill="#f0b90b">Alert</tspan></text>
  <rect x="984" y="236" width="140" height="5" rx="2.5" fill="#f0b90b" />

  <!-- With direction=rtl, text-anchor=start places the visual right edge at x=1124 -->
  <text x="1124" y="318" text-anchor="start" font-family="Segoe UI, Tahoma, Arial, sans-serif" font-size="48" font-weight="800" fill="#eaecef" direction="rtl" unicode-bidi="embed">أسعار الذهب اليوم في السعودية</text>
  <text x="1124" y="388" text-anchor="start" font-family="Segoe UI, Tahoma, Arial, sans-serif" font-size="36" font-weight="700" fill="#f0b90b" direction="rtl" unicode-bidi="embed">أسعار الذهب بالريال · عيار 24 و22 و21 و18</text>
  <text x="1124" y="446" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="24" font-weight="600" fill="#b7bdc6">Live gold prices in SAR · Zakat · Advice · Alerts</text>

  <!-- Arabic feature pills -->
  <g transform="translate(504, 480)" font-family="Segoe UI, Tahoma, Arial, sans-serif" font-size="20" font-weight="700">
    <rect x="0" y="0" width="192" height="48" rx="14" fill="#161a1f" stroke="#2b3139" stroke-width="1.5" />
    <text x="96" y="31" text-anchor="middle" fill="#b7bdc6" direction="rtl" unicode-bidi="embed">تنبيهات السعر</text>

    <rect x="208" y="0" width="196" height="48" rx="14" fill="#161a1f" stroke="#2b3139" stroke-width="1.5" />
    <text x="306" y="31" text-anchor="middle" fill="#b7bdc6" direction="rtl" unicode-bidi="embed">حاسبة الزكاة</text>

    <rect x="420" y="0" width="200" height="48" rx="14" fill="#161a1f" stroke="#2b3139" stroke-width="1.5" />
    <text x="520" y="31" text-anchor="middle" fill="#eaecef" direction="rtl" unicode-bidi="embed">تحديث مباشر بالريال</text>
  </g>
</svg>`;
}

async function generatePng(svg: string, fileName: string) {
  const outPath = resolve(PUBLIC_DIR, fileName);
  await sharp(Buffer.from(svg, 'utf8'))
    .resize(WIDTH, HEIGHT)
    .png({ compressionLevel: 9, adaptiveFiltering: true, palette: true, quality: 92 })
    .toFile(outPath);

  const meta = await sharp(outPath).metadata();
  const size = statSync(outPath).size;
  if (meta.width !== WIDTH || meta.height !== HEIGHT) {
    throw new Error(`${fileName}: expected ${WIDTH}x${HEIGHT}, got ${meta.width}x${meta.height}`);
  }
  if (size > MAX_BYTES) {
    throw new Error(`${fileName}: ${size} bytes exceeds ${MAX_BYTES} bytes limit`);
  }
  console.log(`Generated public/${fileName} (${meta.width}x${meta.height}, ${(size / 1024).toFixed(1)} KB)`);
}

async function main() {
  await generatePng(buildEnglishOgSvg(), 'og-image.png');
  await generatePng(buildArabicOgSvg(), 'og-image-ar.png');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
