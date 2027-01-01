// International market data (Frankfurter): gold & silver in USD, and USD/INR.
// This is NOT the Indian retail rate: it excludes import duty, GST and local premiums.

import { purityInfo } from "./purity";
import type { Metal, Purity, RateEntry } from "./types";

export const TROY_OZ_GRAMS = 31.1034768;
export const MARKET_SOURCE = "Frankfurter";
export const HISTORY_START = "1991-01-01";

export interface MarketDay {
  /** yyyy-mm-dd (primary key) */
  date: string;
  /** USD per troy ounce */
  xauUsd: number | null;
  xagUsd: number | null;
  /** INR per USD */
  usdInr: number | null;
  source: string;
  fetchedAt: string;
}

export interface FrankfurterRow {
  date: string;
  base: string;
  quote: string;
  rate: number;
}

function isWeekend(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
}

/**
 * Turns Frankfurter rows (base USD, quotes INR/XAU/XAG) into one record per day.
 * Weekend rows are dropped: markets are closed and providers repeat Friday's value.
 * Missing values stay null; nothing is filled in.
 */
export function parseFrankfurter(rows: FrankfurterRow[], fetchedAt: string): MarketDay[] {
  const byDate = new Map<string, MarketDay>();
  for (const r of rows) {
    if (r.base !== "USD" || !(r.rate > 0) || isWeekend(r.date)) continue;
    const d = byDate.get(r.date) ?? { date: r.date, xauUsd: null, xagUsd: null, usdInr: null, source: MARKET_SOURCE, fetchedAt };
    if (r.quote === "INR") d.usdInr = r.rate;
    else if (r.quote === "XAU") d.xauUsd = 1 / r.rate;
    else if (r.quote === "XAG") d.xagUsd = 1 / r.rate;
    byDate.set(r.date, d);
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** International price in INR per gram of PURE metal, or null if a value is missing. */
export function intlPerGram(day: MarketDay, metal: Metal): number | null {
  const usd = metal === "gold" ? day.xauUsd : day.xagUsd;
  if (usd === null || day.usdInr === null) return null;
  return (usd * day.usdInr) / TROY_OZ_GRAMS;
}

/** International price for a purity (pure price × purity fraction). Still not a retail rate. */
export function intlForPurity(day: MarketDay, metal: Metal, purity: Purity): number | null {
  const p = intlPerGram(day, metal);
  return p === null ? null : p * purityInfo(purity).fraction;
}

/** Latest day on or before `date` that has a value for `metal`. */
export function dayOnOrBefore(days: MarketDay[], date: string, metal: Metal): MarketDay | null {
  let best: MarketDay | null = null;
  for (const d of days) {
    if (d.date > date || intlPerGram(d, metal) === null) continue;
    if (!best || d.date > best.date) best = d;
  }
  return best;
}

export function latestDay(days: MarketDay[], metal: Metal): MarketDay | null {
  return dayOnOrBefore(days, "9999-12-31", metal);
}

export interface IntlChange {
  latest: MarketDay;
  previous: MarketDay | null;
  perGram: number;
  change: number | null;
  changePct: number | null;
}

export function intlDailyChange(days: MarketDay[], metal: Metal): IntlChange | null {
  const latest = latestDay(days, metal);
  if (!latest) return null;
  const prevDate = new Date(Date.parse(`${latest.date}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  const previous = dayOnOrBefore(days, prevDate, metal);
  const perGram = intlPerGram(latest, metal)!;
  if (!previous) return { latest, previous: null, perGram, change: null, changePct: null };
  const prev = intlPerGram(previous, metal)!;
  return { latest, previous, perGram, change: perGram - prev, changePct: ((perGram - prev) / prev) * 100 };
}

export interface RetailEstimate {
  /** Your last saved retail rate. */
  base: RateEntry;
  baseDay: MarketDay;
  latestDay: MarketDay;
  /** Move in the international price since the retail rate was saved. */
  movePct: number;
  estimate: number;
  /** Retail premium over the international price on the day the retail rate was saved. */
  premiumPct: number;
}

/**
 * ESTIMATE ONLY: your last saved Indian retail rate moved by the change in the international
 * price since then. Assumes duty, GST and local premium stayed the same. Never saved as a rate.
 * Returns null when there's nothing newer than the saved rate.
 */
export function retailEstimate(rate: RateEntry, days: MarketDay[]): RetailEstimate | null {
  const baseDay = dayOnOrBefore(days, rate.date, rate.metal);
  const last = latestDay(days, rate.metal);
  if (!baseDay || !last) return null;
  const basePure = intlPerGram(baseDay, rate.metal)!;
  const lastPure = intlPerGram(last, rate.metal)!;
  const premiumPct = (rate.pricePerGram / (basePure * purityInfo(rate.purity).fraction) - 1) * 100;
  if (last.date <= rate.date) return { base: rate, baseDay, latestDay: last, movePct: 0, estimate: rate.pricePerGram, premiumPct };
  const move = lastPure / basePure;
  return { base: rate, baseDay, latestDay: last, movePct: (move - 1) * 100, estimate: rate.pricePerGram * move, premiumPct };
}

// ---------- Sync ----------

export type MarketFetcher = (from: string, to: string) => Promise<FrankfurterRow[]>;

/** Fetches through our own API route (which caches Frankfurter). */
export class MarketError extends Error {
  constructor(message: string, public status: number, public retryAfterSec?: number) { super(message); }
}

export const apiFetcher: MarketFetcher = async (from, to) => {
  const res = await fetch(`/api/market?from=${from}&to=${to}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const retry = Number(res.headers.get("Retry-After")) || undefined;
    throw new MarketError(body.error ?? `Price source error (${res.status})`, res.status, retry);
  }
  return res.json();
};

export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

export interface MarketStore {
  latestDate(): Promise<string | null>;
  earliestDate(): Promise<string | null>;
  put(days: MarketDay[]): Promise<void>;
}

export const marketStoreEarliest = (s: MarketStore) => s.earliestDate();

/** Brings stored data up to today. Starts with the last 400 days if nothing is stored yet. */
export async function syncRecent(store: MarketStore, fetcher: MarketFetcher, today: string, now = new Date()): Promise<number> {
  const last = await store.latestDate();
  // Re-fetch the last stored day too: the provider may publish late.
  const from = last ? addDays(last, -3) : addDays(today, -400);
  if (from > today) return 0;
  const days = parseFrankfurter(await fetcher(from, today), now.toISOString());
  await store.put(days);
  return days.length;
}

/** Ranges starting before this date are rate-limited upstream (10 requests/minute per IP). */
export const RATE_LIMITED_BEFORE = "2021-01-01";

/**
 * The next older block of history to fetch, or null when history is complete.
 * Blocks have fixed boundaries (the rest of the current year, then whole calendar years, then
 * 5-year blocks before 2021) so every user asks for identical URLs and the server cache serves them.
 */
export function nextBackfillRange(earliest: string | null): { from: string; to: string } | null {
  if (!earliest || earliest <= addDays(HISTORY_START, 7)) return null;
  const y = Number(earliest.slice(0, 4));
  const to = addDays(earliest, -1);
  // Finish the partial year first.
  if (earliest.slice(5) > "01-07") return { from: `${y}-01-01` < HISTORY_START ? HISTORY_START : `${y}-01-01`, to };
  const end = y - 1;
  if (end >= 2021) return { from: `${end}-01-01`, to: `${end}-12-31` };
  const start = 1991 + 5 * Math.floor((end - 1991) / 5);
  return { from: `${Math.max(start, 1991)}-01-01`, to: `${end}-12-31` };
}

/** Fetches one older block of history. Returns false when history is complete. */
export async function backfillStep(store: MarketStore, fetcher: MarketFetcher, now = new Date()): Promise<boolean> {
  const range = nextBackfillRange(await store.earliestDate());
  if (!range) return false;
  const days = parseFrankfurter(await fetcher(range.from, range.to), now.toISOString()).filter((d) => d.date >= range.from);
  if (!days.length) return false;
  await store.put(days);
  return range.from > HISTORY_START;
}

export function validRange(from: string | null, to: string | null): string | null {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!from || !to || !iso.test(from) || !iso.test(to)) return "from and to must be yyyy-mm-dd";
  if (from > to) return "from must be before to";
  if (from < HISTORY_START) return `history starts ${HISTORY_START}`;
  if (Date.parse(to) - Date.parse(from) > 1830 * 86400000) return "range too long (max 5 years per request)";
  return null;
}
