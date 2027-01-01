import { describe, expect, it } from "vitest";
import { allModelsToday, backtest, breakEvenMove, forecastAt, outlook, prepare, whatIf } from "../outlook";
import type { Point } from "../patterns";

// Deterministic PRNG + normal draws so tests are repeatable.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
function normal(r: () => number) {
  const u = Math.max(r(), 1e-12), v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function series(n: number, drift: number, vol: number, seed = 1): Point[] {
  const r = rng(seed);
  let lp = Math.log(1000);
  const out: Point[] = [];
  const start = Date.UTC(2000, 0, 3);
  for (let i = 0; i < n; i++) {
    out.push({ date: new Date(start + i * 86400000).toISOString().slice(0, 10), v: Math.exp(lp) });
    lp += drift + vol * normal(r);
  }
  return out;
}

describe("forecasts use only past data", () => {
  it("a forecast at t does not change when later prices change", () => {
    const a = series(1500, 0.0003, 0.01, 7);
    const b = a.map((p, i) => (i > 1000 ? { ...p, v: p.v * 3 } : p));
    for (const m of ["flat", "drift", "trend", "history"] as const) {
      expect(forecastAt(prepare(a), 1000, 63, m)).toEqual(forecastAt(prepare(b), 1000, 63, m));
    }
  });

  it("needs three years of history", () => {
    expect(forecastAt(prepare(series(500, 0, 0.01)), 499, 21, "flat")).toBeNull();
  });
});

describe("backtest", () => {
  it("on a steady uptrend, growth models beat 'stays the same'", () => {
    const bt = backtest(prepare(series(3000, 0.0008, 0.0005, 3)), "12M");
    const flat = bt.scores.find((s) => s.model === "flat")!;
    const drift = bt.scores.find((s) => s.model === "drift")!;
    expect(drift.beatsFlat).toBe(true);
    expect(drift.avgMissPct).toBeLessThan(flat.avgMissPct / 5);
    expect(bt.midModel).not.toBe("flat");
  });

  it("on a random walk with no drift, nothing reliably beats 'stays the same' and ranges cover about 80%", () => {
    const bt = backtest(prepare(series(6000, 0, 0.01, 11)), "3M");
    const flat = bt.scores.find((s) => s.model === "flat")!;
    expect(flat.coverage).toBeGreaterThan(0.7);
    expect(flat.coverage).toBeLessThan(0.9);
    const trend = bt.scores.find((s) => s.model === "trend")!;
    expect(trend.beatsFlat).toBe(false); // chasing noise loses
  });

  it("all models are scored on the same dates", () => {
    const bt = backtest(prepare(series(2500, 0.0002, 0.01, 5)), "1M");
    const ns = new Set(bt.scores.map((s) => s.n));
    expect(ns.size).toBe(1);
  });

  it("falls back to 'stays the same' for the middle when no model beats it", () => {
    const bt = backtest(prepare(series(6000, 0, 0.01, 11)), "3M");
    if (!bt.scores.some((s) => s.beatsFlat)) expect(bt.midModel).toBe("flat");
    else expect(bt.scores.find((s) => s.model === bt.midModel)!.beatsFlat).toBe(true);
  });
});

describe("outlook", () => {
  it("returns low < middle < high for every horizon, wider for longer horizons", () => {
    const o = outlook(series(4000, 0.0003, 0.01, 9))!;
    expect(o.map((x) => x.horizon)).toEqual(["1M", "3M", "12M"]);
    for (const r of o) {
      expect(r.loPct).toBeLessThan(r.midPct);
      expect(r.midPct).toBeLessThan(r.hiPct);
    }
    expect(o[2].hiPct - o[2].loPct).toBeGreaterThan(o[0].hiPct - o[0].loPct);
  });

  it("'stays the same' has a middle of exactly 0%", () => {
    const m = allModelsToday(series(1500, 0.0003, 0.01), 21);
    expect(m.flat!.midPct).toBe(0);
  });

  it("is null without enough history", () => {
    expect(outlook(series(300, 0, 0.01))).toBeNull();
  });
});

describe("what-if", () => {
  it("moves only the metal part", () => {
    // ₹1,17,830 of gold + ₹60,000 held as rupees, paid ₹2,00,000
    const w = whatIf(117830, 60000, 200000, 10);
    expect(w.value).toBeCloseTo(117830 * 1.1 + 60000, 6);
    expect(w.change).toBeCloseTo(11783, 6);
    expect(w.profitLoss).toBeCloseTo(117830 * 1.1 + 60000 - 200000, 6);
  });

  it("break-even move: the brief's example needs +18.8%", () => {
    expect(breakEvenMove(117830.025, 0, 140000)!).toBeCloseTo(18.815, 2);
    expect(breakEvenMove(0, 100, 50)).toBeNull();
  });
});
