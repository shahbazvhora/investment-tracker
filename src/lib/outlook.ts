// Outlook: simple range models, backtested using only data known at each point in time.
// Ranges, not predictions. Every model is compared with "price stays the same".

import type { Point } from "./patterns";

export const HORIZONS = [
  { key: "1M", label: "1 month", days: 21 },
  { key: "3M", label: "3 months", days: 63 },
  { key: "12M", label: "12 months", days: 252 },
] as const;
export type HorizonKey = (typeof HORIZONS)[number]["key"];

export type ModelKey = "flat" | "drift" | "trend" | "history";

export const MODELS: { key: ModelKey; name: string; about: string }[] = [
  { key: "flat", name: "Price stays the same", about: "Middle = today's price. Range from how much the price swung over the past year." },
  { key: "drift", name: "Long-run growth", about: "Middle = today's price grown at the average rate of the last 10 years. Same swing-based range." },
  { key: "trend", name: "Recent trend", about: "Middle = today's price grown at the last 12 months' rate. Same swing-based range." },
  { key: "history", name: "Past moves", about: "Middle and range = the typical, low and high moves over every past stretch of the same length." },
];

/** Ranges cover the 10th–90th percentile: 8 in 10 outcomes should land inside. */
export const RANGE_COVERAGE = 0.8;
const Z = 1.2815515655446004; // 90th percentile of a standard normal
const YEAR = 252;
const MIN_HISTORY = 3 * YEAR;

/** A forecast in log-return space relative to the price at the origin. */
export interface LogForecast { lo: number; mid: number; hi: number }

export interface Prepared {
  points: Point[];
  logp: Float64Array;
  /** Prefix sums of daily log returns and their squares: sums over r[1..i]. */
  s1: Float64Array;
  s2: Float64Array;
}

export function prepare(points: Point[]): Prepared {
  const n = points.length;
  const logp = new Float64Array(n), s1 = new Float64Array(n), s2 = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    logp[i] = Math.log(points[i].v);
    if (i > 0) {
      const r = logp[i] - logp[i - 1];
      s1[i] = s1[i - 1] + r;
      s2[i] = s2[i - 1] + r * r;
    }
  }
  return { points, logp, s1, s2 };
}

/** Mean and sample SD of daily log returns over the `window` returns ending at index t (uses only data ≤ t). */
function stats(p: Prepared, t: number, window: number) {
  const w = Math.min(window, t);
  const a = t - w;
  const sum = p.s1[t] - p.s1[a], sq = p.s2[t] - p.s2[a];
  const mean = sum / w;
  const variance = w > 1 ? Math.max((sq - w * mean * mean) / (w - 1), 0) : 0;
  return { mean, sd: Math.sqrt(variance) };
}

function quantileSorted(s: Float64Array, q: number): number {
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/**
 * Forecast made at index t for h trading days ahead, using ONLY prices up to and including t.
 * Returns null when there isn't enough history yet.
 */
export function forecastAt(p: Prepared, t: number, h: number, model: ModelKey): LogForecast | null {
  if (t < MIN_HISTORY) return null;
  const vol = stats(p, t, YEAR).sd * Math.sqrt(h);
  switch (model) {
    case "flat":
      return { lo: -Z * vol, mid: 0, hi: Z * vol };
    case "drift": {
      const m = stats(p, t, 10 * YEAR).mean * h;
      return { lo: m - Z * vol, mid: m, hi: m + Z * vol };
    }
    case "trend": {
      const m = stats(p, t, YEAR).mean * h;
      return { lo: m - Z * vol, mid: m, hi: m + Z * vol };
    }
    case "history": {
      // every past h-day move that had finished by t
      const count = t - h + 1;
      if (count < 2 * YEAR) return null;
      const moves = new Float64Array(count);
      for (let j = h; j <= t; j++) moves[j - h] = p.logp[j] - p.logp[j - h];
      moves.sort();
      return { lo: quantileSorted(moves, 0.1), mid: quantileSorted(moves, 0.5), hi: quantileSorted(moves, 0.9) };
    }
  }
}

export interface ModelScore {
  model: ModelKey;
  /** Forecasts checked. */
  n: number;
  /** Average miss of the middle, in % (log-return based). */
  avgMissPct: number;
  /** Share of outcomes inside the range (target 0.8). */
  coverage: number;
  /** Positive = smaller misses than "price stays the same". */
  skillVsFlat: number;
  beatsFlat: boolean;
}

export interface BacktestSample { origin: string; target: string; start: number; actual: number; lo: number; mid: number; hi: number }

export interface HorizonBacktest {
  horizon: HorizonKey;
  days: number;
  scores: ModelScore[];
  /** Model used for the middle: the one with the smallest misses, if it beat "stays the same"; else "flat". */
  midModel: ModelKey;
  /** Model used for the range: coverage closest to 80%. */
  rangeModel: ModelKey;
  /** Past forecasts from the range model, for the accuracy chart (in ₹, not log). */
  samples: BacktestSample[];
}

/**
 * Walks forward through history, one forecast per `step` trading days, and scores each model
 * against what actually happened. Only data up to each origin is used for its forecast.
 */
export function backtest(p: Prepared, horizon: HorizonKey, step = 21): HorizonBacktest {
  const h = HORIZONS.find((x) => x.key === horizon)!.days;
  const n = p.points.length;
  const acc: Record<ModelKey, { err: number; inside: number; n: number; rows: BacktestSample[] }> = {
    flat: { err: 0, inside: 0, n: 0, rows: [] }, drift: { err: 0, inside: 0, n: 0, rows: [] },
    trend: { err: 0, inside: 0, n: 0, rows: [] }, history: { err: 0, inside: 0, n: 0, rows: [] },
  };
  // Start where every model can forecast, so all are scored on the same dates.
  const start = Math.max(MIN_HISTORY, 2 * YEAR + h - 1);
  for (let t = start; t + h < n; t += step) {
    const actual = p.logp[t + h] - p.logp[t];
    const price = p.points[t].v;
    for (const m of MODELS) {
      const f = forecastAt(p, t, h, m.key);
      if (!f) continue;
      const a = acc[m.key];
      a.n++;
      a.err += Math.abs(actual - f.mid);
      if (actual >= f.lo && actual <= f.hi) a.inside++;
      a.rows.push({
        origin: p.points[t].date, target: p.points[t + h].date, start: price, actual: p.points[t + h].v,
        lo: price * Math.exp(f.lo), mid: price * Math.exp(f.mid), hi: price * Math.exp(f.hi),
      });
    }
  }
  const flatErr = acc.flat.n ? acc.flat.err / acc.flat.n : 0;
  const scores: ModelScore[] = MODELS.map((m) => {
    const a = acc[m.key];
    const avg = a.n ? a.err / a.n : 0;
    const skill = flatErr > 0 ? 1 - avg / flatErr : 0;
    return { model: m.key, n: a.n, avgMissPct: avg * 100, coverage: a.n ? a.inside / a.n : 0, skillVsFlat: skill, beatsFlat: m.key !== "flat" && a.n > 0 && avg < flatErr };
  });
  const bestMid = [...scores].filter((s) => s.n > 0).sort((a, b) => a.avgMissPct - b.avgMissPct)[0];
  const midModel = bestMid && bestMid.beatsFlat ? bestMid.model : "flat";
  const rangeModel = [...scores].filter((s) => s.n > 0)
    .sort((a, b) => Math.abs(a.coverage - RANGE_COVERAGE) - Math.abs(b.coverage - RANGE_COVERAGE) || (a.model === "flat" ? -1 : 1))[0]?.model ?? "flat";
  return { horizon, days: h, scores, midModel, rangeModel, samples: acc[rangeModel].rows };
}

export interface OutlookRange {
  horizon: HorizonKey;
  label: string;
  /** % change from today's price. */
  loPct: number;
  midPct: number;
  hiPct: number;
  midModel: ModelKey;
  rangeModel: ModelKey;
  backtest: HorizonBacktest;
}

const toPct = (x: number) => (Math.exp(x) - 1) * 100;

/** Today's ranges for every horizon, with the backtest behind each. */
export function outlook(points: Point[]): OutlookRange[] | null {
  const p = prepare(points);
  const t = points.length - 1;
  if (t < MIN_HISTORY) return null;
  return HORIZONS.map((hz) => {
    const bt = backtest(p, hz.key);
    const mid = forecastAt(p, t, hz.days, bt.midModel)!;
    const range = forecastAt(p, t, hz.days, bt.rangeModel)!;
    // Centre the chosen range on the chosen middle so the two agree.
    const shift = mid.mid - range.mid;
    return {
      horizon: hz.key, label: hz.label,
      loPct: toPct(range.lo + shift), midPct: toPct(mid.mid), hiPct: toPct(range.hi + shift),
      midModel: bt.midModel, rangeModel: bt.rangeModel, backtest: bt,
    };
  });
}

/** Every model's forecast made today, for the comparison table. */
export function allModelsToday(points: Point[], h: number): Record<ModelKey, { loPct: number; midPct: number; hiPct: number } | null> {
  const p = prepare(points);
  const t = points.length - 1;
  const out = {} as Record<ModelKey, { loPct: number; midPct: number; hiPct: number } | null>;
  for (const m of MODELS) {
    const f = forecastAt(p, t, h, m.key);
    out[m.key] = f ? { loPct: toPct(f.lo), midPct: toPct(f.mid), hiPct: toPct(f.hi) } : null;
  }
  return out;
}

// ---------- What-if ----------

export interface WhatIf {
  value: number;
  change: number;
  profitLoss: number;
  profitLossPct: number | null;
}

/**
 * Effect of a metal price move on holdings. Only the metal part moves; rupees held in schemes don't.
 * metalValue: current value of the metal; otherValue: everything that doesn't move with this metal.
 */
export function whatIf(metalValue: number, otherValue: number, paid: number, movePct: number): WhatIf {
  const value = metalValue * (1 + movePct / 100) + otherValue;
  const before = metalValue + otherValue;
  return { value, change: value - before, profitLoss: value - paid, profitLossPct: paid > 0 ? ((value - paid) / paid) * 100 : null };
}

/** The metal price move at which value equals what you paid, or null if no metal. */
export function breakEvenMove(metalValue: number, otherValue: number, paid: number): number | null {
  if (metalValue <= 0) return null;
  return ((paid - otherValue) / metalValue - 1) * 100;
}
