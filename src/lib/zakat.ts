import { convert } from './units.ts';

export type ZakatKarat = 24 | 22 | 21 | 18;

export interface GoldHolding {
  id: string;
  grams: number;
  karat: ZakatKarat;
}

export interface HoldingBreakdown {
  id: string;
  grams: number;
  karat: ZakatKarat;
  purity: number;
  pureGrams: number;
  valueSar: number;
}

export interface ZakatSummary {
  holdings: HoldingBreakdown[];
  totalGrams: number;
  totalPureGrams: number;
  nisabGrams: number;
  nisabSar: number;
  meetsNisab: boolean;
  sarPerGram24k: number;
  totalValueSar: number;
  zakatDueSar: number;
  zakatDuePureGrams: number;
}

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export const ZAKAT_KARATS: readonly ZakatKarat[] = [24, 22, 21, 18];

export const ZAKAT_PURITY: Record<ZakatKarat, number> = {
  24: 1.0,
  22: 0.916,
  21: 0.875,
  18: 0.75,
};

export const NISAB_GRAMS = 85;
export const ZAKAT_RATE = 0.025;
export const ZAKAT_STORAGE_KEY = 'goldalert.zakat.holdings.v1';

let fallbackIdCounter = 0;

function nextHoldingId(): string {
  try {
    const uuid = globalThis.crypto?.randomUUID?.();
    if (typeof uuid === 'string' && uuid.length > 0) {
      return uuid;
    }
  } catch {
    // Fall back to monotonic counter + timestamp below.
  }
  fallbackIdCounter += 1;
  return `zakat-${Date.now()}-${fallbackIdCounter}`;
}

const FP_SCALE = 1e10;

function normalizeFP(n: number): number {
  if (!Number.isFinite(n)) {
    return 0;
  }
  const scaled = n * FP_SCALE;
  if (Math.abs(scaled) <= Number.MAX_SAFE_INTEGER) {
    return Math.round(scaled) / FP_SCALE;
  }
  return n;
}

export function isZakatKarat(v: unknown): v is ZakatKarat {
  return v === 24 || v === 22 || v === 21 || v === 18;
}

export function zakatPurity(karat: ZakatKarat): number {
  return isZakatKarat(karat) ? ZAKAT_PURITY[karat] : ZAKAT_PURITY[24];
}

export function toPureGoldGrams(grams: number, karat: ZakatKarat): number {
  const safeGrams = Number.isFinite(grams) && grams > 0 ? grams : 0;
  return normalizeFP(safeGrams * zakatPurity(karat));
}

export function sarPerGram24kFromSpot(usdPerOz: number, sarRate: number): number {
  if (!Number.isFinite(usdPerOz) || usdPerOz <= 0 || !Number.isFinite(sarRate) || sarRate <= 0) {
    return 0;
  }
  return convert(usdPerOz, sarRate, 'gram', 24);
}

export function calculateZakat(
  holdings: readonly GoldHolding[],
  sarPerGram24k: number,
): ZakatSummary {
  const safePrice = Number.isFinite(sarPerGram24k) && sarPerGram24k > 0 ? sarPerGram24k : 0;
  let gramsSum = 0;
  let gramsComp = 0;
  let pureSum = 0;
  let pureComp = 0;

  const breakdown: HoldingBreakdown[] = holdings.map((holding) => {
    const safeKarat: ZakatKarat = isZakatKarat(holding.karat) ? holding.karat : 24;
    const safeGrams = Number.isFinite(holding.grams) && holding.grams > 0 ? holding.grams : 0;
    const purity = zakatPurity(safeKarat);
    const pureGrams = toPureGoldGrams(safeGrams, safeKarat);
    const valueSar = pureGrams * safePrice;

    const nextGrams = gramsSum + safeGrams;
    gramsComp += Math.abs(gramsSum) >= Math.abs(safeGrams)
      ? (gramsSum - nextGrams) + safeGrams
      : (safeGrams - nextGrams) + gramsSum;
    gramsSum = nextGrams;

    const nextPure = pureSum + pureGrams;
    pureComp += Math.abs(pureSum) >= Math.abs(pureGrams)
      ? (pureSum - nextPure) + pureGrams
      : (pureGrams - nextPure) + pureSum;
    pureSum = nextPure;

    return {
      id: typeof holding.id === 'string' && holding.id.length > 0 ? holding.id : nextHoldingId(),
      grams: safeGrams,
      karat: safeKarat,
      purity,
      pureGrams,
      valueSar,
    };
  });

  const totalGrams = normalizeFP(gramsSum + gramsComp);
  const totalPureGrams = normalizeFP(pureSum + pureComp);
  const nisabSar = NISAB_GRAMS * safePrice;
  const meetsNisab = totalPureGrams >= NISAB_GRAMS;
  const totalValueSar = totalPureGrams * safePrice;
  const zakatDueSar = meetsNisab ? totalValueSar * ZAKAT_RATE : 0;
  const zakatDuePureGrams = meetsNisab ? totalPureGrams * ZAKAT_RATE : 0;

  return {
    holdings: breakdown,
    totalGrams,
    totalPureGrams,
    nisabGrams: NISAB_GRAMS,
    nisabSar,
    meetsNisab,
    sarPerGram24k: safePrice,
    totalValueSar,
    zakatDueSar,
    zakatDuePureGrams,
  };
}

export function zakatStatusKey(
  summary: Pick<ZakatSummary, 'meetsNisab'>,
): 'zakat.statusDue' | 'zakat.statusNoDue' {
  return summary.meetsNisab ? 'zakat.statusDue' : 'zakat.statusNoDue';
}

export function createHolding(karat: ZakatKarat = 21, grams = 0): GoldHolding {
  const safeKarat: ZakatKarat = isZakatKarat(karat) ? karat : 21;
  const safeGrams = Number.isFinite(grams) && grams > 0 ? grams : 0;
  return {
    id: nextHoldingId(),
    grams: safeGrams,
    karat: safeKarat,
  };
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

function sanitizeGrams(raw: unknown): number {
  const numeric =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw.trim() !== ''
        ? Number(raw)
        : NaN;
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
}

function sanitizeHoldingsList(items: readonly unknown[]): GoldHolding[] {
  const seenIds = new Set<string>();
  const result: GoldHolding[] = [];

  for (const item of items) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const record = item as Record<string, unknown>;
    if (!isZakatKarat(record.karat)) {
      continue;
    }

    const grams = sanitizeGrams(record.grams);
    let id = typeof record.id === 'string' ? record.id.trim() : '';
    while (!id || seenIds.has(id)) {
      id = nextHoldingId();
    }
    seenIds.add(id);

    result.push({
      id,
      grams,
      karat: record.karat,
    });
  }

  return result;
}

export function parseHoldings(raw: string | null): GoldHolding[] {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return sanitizeHoldingsList(parsed);
  } catch {
    return [];
  }
}

export function loadHoldings(storage: StorageLike | null = defaultStorage()): GoldHolding[] {
  if (!storage) {
    return [];
  }
  try {
    return parseHoldings(storage.getItem(ZAKAT_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function saveHoldings(
  holdings: readonly GoldHolding[],
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    const sanitized = sanitizeHoldingsList(holdings);
    storage.setItem(ZAKAT_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore quota or storage access errors.
  }
}

export function hasStoredHoldings(storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) {
    return false;
  }
  try {
    return storage.getItem(ZAKAT_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}
