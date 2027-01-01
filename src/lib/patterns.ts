// Pattern analysis on international price history. Pure functions, no UI.

import { intlPerGram, type MarketDay } from "./market";
import type { Metal } from "./types";

export interface Point {
  /** yyyy-mm-dd */
  date: string;
  v: number;
}

export type Basis = "inr" | "usd" | "fx";

/** INR per gram (pure), USD per ounce, or the USD/INR rate itself. Days without data are skipped. */
export function priceSeries(days: MarketDay[], metal: Metal, basis: Basis = "inr"): Point[] {
  const out: Point[] = [];
  for (const d of days) {
    let v: number | null;
    if (basis === "inr") v = intlPerGram(d, metal);
    else if (basis === "usd") v = metal === "gold" ? d.xauUsd : d.xagUsd;
    else v = d.usdInr;
    if (v !== null && v > 0) out.push({ date: d.date, v });
  }
  return out;
}

const pct = (a: number, b: number) => ((b - a) / a) * 100;

// ---------- Yearly returns ----------

export interface YearReturn {
  year: number;
  start: number;
  end: number;
  pct: number;
  /** true for the first year (no prior year-end) and the current, unfinished year. */
  partial: boolean;
}

/** Return for each calendar year: last price of the year vs last price of the year before. */
export function yearlyReturns(points: Point[], today?: string): YearReturn[] {
  const lastOfYear = new Map<number, Point>();
  const firstOfYear = new Map<number, Point>();
  for (const p of points) {
    const y = Number(p.date.slice(0, 4));
    if (!firstOfYear.has(y)) firstOfYear.set(y, p);
    lastOfYear.set(y, p);
  }
  const years = [...lastOfYear.keys()].sort((a, b) => a - b);
  const currentYear = today ? Number(today.slice(0, 4)) : null;
  return years.map((y) => {
    const prev = lastOfYear.get(y - 1);
    const start = prev ?? firstOfYear.get(y)!;
    const end = lastOfYear.get(y)!;
    const yearUnfinished = currentYear === y && (today ?? "") < `${y}-12-31`;
    return { year: y, start: start.v, end: end.v, pct: pct(start.v, end.v), partial: !prev || yearUnfinished };
  });
}

// ---------- Seasonality ----------

export interface MonthReturn { ym: string; month: number; pct: number }

/** Month-on-month returns: last price of each month vs last price of the previous calendar month. */
export function monthlyReturns(points: Point[]): MonthReturn[] {
  const last = new Map<string, Point>();
  for (const p of points) last.set(p.date.slice(0, 7), p);
  const out: MonthReturn[] = [];
  for (const [ym, p] of last) {
    const [y, m] = ym.split("-").map(Number);
    const prevYm = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
    const prev = last.get(prevYm);
    if (prev) out.push({ ym, month: m, pct: pct(prev.v, p.v) });
  }
  return out.sort((a, b) => (a.ym < b.ym ? -1 : 1));
}

export interface MonthStat {
  month: number;
  avg: number;
  median: number;
  /** Share of years this month rose (0–1). */
  upShare: number;
  n: number;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function seasonality(points: Point[]): MonthStat[] {
  const rets = monthlyReturns(points);
  return Array.from({ length: 12 }, (_, i) => {
    const xs = rets.filter((r) => r.month === i + 1).map((r) => r.pct);
    return {
      month: i + 1,
      avg: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0,
      median: xs.length ? median(xs) : 0,
      upShare: xs.length ? xs.filter((x) => x > 0).length / xs.length : 0,
      n: xs.length,
    };
  });
}

/** Standard deviation of all monthly returns: how big a typical month's move is. */
export function monthlySpread(points: Point[]): number {
  const xs = monthlyReturns(points).map((r) => r.pct);
  if (xs.length < 2) return 0;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (xs.length - 1));
}

// ---------- Drawdowns ----------

export interface Drawdown {
  peakDate: string;
  peak: number;
  troughDate: string;
  trough: number;
  /** Negative percent, e.g. -28.4 */
  depthPct: number;
  /** First date back at or above the peak, or null if not yet recovered. */
  recoveryDate: string | null;
  daysToTrough: number;
  /** Peak to recovery, in calendar days. null if not recovered. */
  daysToRecover: number | null;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** Every peak-to-trough fall of at least `minDepthPct`, biggest first. */
export function drawdowns(points: Point[], minDepthPct = 5): Drawdown[] {
  const out: Drawdown[] = [];
  if (!points.length) return out;
  let peak = points[0];
  let trough = points[0];
  const close = (recovery: Point | null) => {
    const depth = pct(peak.v, trough.v);
    if (-depth >= minDepthPct) {
      out.push({
        peakDate: peak.date, peak: peak.v, troughDate: trough.date, trough: trough.v, depthPct: depth,
        recoveryDate: recovery?.date ?? null,
        daysToTrough: daysBetween(peak.date, trough.date),
        daysToRecover: recovery ? daysBetween(peak.date, recovery.date) : null,
      });
    }
  };
  for (const p of points.slice(1)) {
    if (p.v >= peak.v) {
      if (trough.v < peak.v) close(p);
      peak = p;
      trough = p;
    } else if (p.v < trough.v) {
      trough = p;
    }
  }
  if (trough.v < peak.v) close(null);
  return out.sort((a, b) => a.depthPct - b.depthPct);
}

/** How far the latest price is below its all-time high in this series (0 if at a high). */
export function currentDrawdown(points: Point[]): { pct: number; peak: Point } | null {
  if (!points.length) return null;
  const peak = points.reduce((a, b) => (b.v >= a.v ? b : a));
  return { pct: pct(peak.v, points[points.length - 1].v), peak };
}

// ---------- Moving averages & volatility ----------

/** Simple moving average over the last `n` trading days; null until there are n values. */
export function movingAverage(points: Point[], n: number): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    sum += points[i].v;
    if (i >= n) sum -= points[i - n].v;
    out.push(i >= n - 1 ? sum / n : null);
  }
  return out;
}

/** Rolling annualised volatility (%) of daily log returns over `window` trading days. */
export function rollingVolatility(points: Point[], window = 252): { date: string; vol: number }[] {
  const r: number[] = [];
  for (let i = 1; i < points.length; i++) r.push(Math.log(points[i].v / points[i - 1].v));
  const out: { date: string; vol: number }[] = [];
  let s = 0, s2 = 0;
  for (let i = 0; i < r.length; i++) {
    s += r[i]; s2 += r[i] * r[i];
    if (i >= window) { s -= r[i - window]; s2 -= r[i - window] ** 2; }
    if (i >= window - 1) {
      const mean = s / window;
      const variance = Math.max((s2 - window * mean * mean) / (window - 1), 0);
      out.push({ date: points[i + 1].date, vol: Math.sqrt(variance) * Math.sqrt(252) * 100 });
    }
  }
  return out;
}

// ---------- What drove the move: gold in USD vs the rupee ----------

export interface YearDriver {
  year: number;
  partial: boolean;
  /** % change of gold (or silver) in USD */
  usd: number;
  /** % change of USD/INR (positive = rupee weakened) */
  fx: number;
  /** % change in INR */
  inr: number;
  driver: "metal" | "rupee" | "both" | "offset";
  sentence: string;
}

const f1 = (x: number) => `${Math.abs(x).toFixed(1)}%`;

/** Explains a change in INR as the metal's USD move times the USD/INR move: (1+inr) = (1+usd)(1+fx). */
export function explainMove(usd: number, fx: number, metalName = "gold"): Pick<YearDriver, "driver" | "sentence" | "inr"> {
  const inr = ((1 + usd / 100) * (1 + fx / 100) - 1) * 100;
  const lu = Math.log(1 + usd / 100), lf = Math.log(1 + fx / 100);
  const metalPart = `${metalName} ${usd >= 0 ? "rose" : "fell"} ${f1(usd)} in dollars`;
  const fxPart = Math.abs(fx) < 0.05 ? "the rupee barely moved" : `the rupee ${fx >= 0 ? "weakened" : "strengthened"} ${f1(fx)} against the dollar`;
  const total = `so ${metalName} in rupees ${inr >= 0 ? "rose" : "fell"} ${f1(inr)}`;
  let driver: YearDriver["driver"];
  let why: string;
  const big = Math.max(Math.abs(lu), Math.abs(lf)), small = Math.min(Math.abs(lu), Math.abs(lf));
  const opposite = Math.sign(lu) !== Math.sign(lf) && small > 0.0005;
  if (small < big / 3) {
    driver = Math.abs(lu) >= Math.abs(lf) ? "metal" : "rupee";
    why = driver === "metal" ? `Mostly the global ${metalName} price.` : "Mostly the rupee.";
    if (opposite && driver === "metal") why += lf > 0 ? " The rupee cushioned it a little." : " The rupee took a little away.";
  } else if (opposite) {
    driver = "offset";
    why = Math.abs(lu) >= Math.abs(lf)
      ? `The rupee ${lf > 0 ? "cushioned the fall" : "took some of the gain away"}.`
      : `The rupee's move outweighed the ${metalName} price.`;
  } else {
    driver = "both"; why = "Both the global price and the rupee played a part.";
  }
  return { inr, driver, sentence: `${cap(metalPart)} and ${fxPart}, ${total}. ${why}` };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function yearlyDrivers(days: MarketDay[], metal: Metal, today?: string): YearDriver[] {
  const usd = yearlyReturns(priceSeries(days, metal, "usd"), today);
  const fx = new Map(yearlyReturns(priceSeries(days, metal, "fx"), today).map((y) => [y.year, y]));
  const name = metal === "gold" ? "gold" : "silver";
  return usd.flatMap((u) => {
    const f = fx.get(u.year);
    if (!f) return [];
    const e = explainMove(u.pct, f.pct, name);
    return [{ year: u.year, partial: u.partial || f.partial, usd: u.pct, fx: f.pct, ...e }];
  });
}

/** Rebases several series to 100 on their first common date, for one-axis comparison. */
export function indexed(series: Record<string, Point[]>, from: string): { date: string; [k: string]: number | string }[] {
  const keys = Object.keys(series);
  const maps = keys.map((k) => new Map(series[k].filter((p) => p.date >= from).map((p) => [p.date, p.v])));
  const dates = [...maps[0].keys()].filter((d) => maps.every((m) => m.has(d))).sort();
  if (!dates.length) return [];
  const base = maps.map((m) => m.get(dates[0])!);
  return dates.map((d) => {
    const row: { date: string; [k: string]: number | string } = { date: d };
    keys.forEach((k, i) => { row[k] = (maps[i].get(d)! / base[i]) * 100; });
    return row;
  });
}

/** Compound annual growth rate (%) between the first and last points. */
export function cagr(points: Point[]): number | null {
  if (points.length < 2) return null;
  const a = points[0], b = points[points.length - 1];
  const yrs = daysBetween(a.date, b.date) / 365.25;
  return yrs > 0 ? (Math.pow(b.v / a.v, 1 / yrs) - 1) * 100 : null;
}
