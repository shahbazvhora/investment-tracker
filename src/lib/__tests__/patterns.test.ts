import { describe, expect, it } from "vitest";
import type { MarketDay } from "../market";
import {
  cagr, currentDrawdown, drawdowns, explainMove, indexed, monthlyReturns, movingAverage, priceSeries, rollingVolatility,
  seasonality, yearlyDrivers, yearlyReturns, type Point,
} from "../patterns";

const P = (date: string, v: number): Point => ({ date, v });

describe("yearly returns", () => {
  const pts = [P("2024-01-02", 100), P("2024-12-31", 110), P("2025-06-02", 90), P("2025-12-31", 99), P("2026-03-02", 120)];

  it("uses last price of the year vs last price of the year before", () => {
    const y = yearlyReturns(pts, "2026-03-10");
    expect(y.map((r) => r.year)).toEqual([2024, 2025, 2026]);
    expect(y[1].pct).toBeCloseTo(-10, 10); // 110 → 99
    expect(y[2].pct).toBeCloseTo((120 / 99 - 1) * 100, 10);
  });

  it("marks the first year and the unfinished current year as partial", () => {
    const y = yearlyReturns(pts, "2026-03-10");
    expect(y.map((r) => r.partial)).toEqual([true, false, true]);
  });
});

describe("seasonality", () => {
  // Every March rises 10%, every other month flat, for 3 years.
  const pts: Point[] = [];
  let v = 100;
  for (const y of [2023, 2024, 2025]) {
    for (let m = 1; m <= 12; m++) {
      if (m === 3) v *= 1.1;
      pts.push(P(`${y}-${String(m).padStart(2, "0")}-28`, v));
    }
  }

  it("computes month-on-month returns", () => {
    const r = monthlyReturns(pts);
    expect(r[0].ym).toBe("2023-02"); // first month has no previous month
    expect(r.find((x) => x.ym === "2024-03")!.pct).toBeCloseTo(10, 10);
  });

  it("averages each calendar month across years", () => {
    const s = seasonality(pts);
    expect(s[2]).toMatchObject({ month: 3, n: 3, upShare: 1 });
    expect(s[2].avg).toBeCloseTo(10, 10);
    expect(s[0].n).toBe(2); // January: no Dec 2022 data
    expect(s[5].avg).toBeCloseTo(0, 10);
  });
});

describe("drawdowns", () => {
  const pts = [
    P("2020-01-01", 100), P("2020-02-01", 120), P("2020-03-01", 90), P("2020-04-01", 100), P("2020-05-01", 125),
    P("2020-06-01", 118), P("2020-07-01", 126), P("2020-08-01", 100),
  ];

  it("finds peak-to-trough falls, recovery and time to recover, biggest first", () => {
    const d = drawdowns(pts, 5);
    expect(d).toHaveLength(3);
    expect(d[0]).toMatchObject({ peakDate: "2020-02-01", troughDate: "2020-03-01", recoveryDate: "2020-05-01", daysToRecover: 90 });
    expect(d[0].depthPct).toBeCloseTo(-25, 10);
    // the latest fall has not recovered
    expect(d[1]).toMatchObject({ peakDate: "2020-07-01", recoveryDate: null, daysToRecover: null });
    expect(d[2].depthPct).toBeCloseTo((118 / 125 - 1) * 100, 10);
  });

  it("ignores falls smaller than the threshold", () => {
    expect(drawdowns(pts, 10).map((x) => x.peakDate)).toEqual(["2020-02-01", "2020-07-01"]);
  });

  it("reports distance from the all-time high", () => {
    const c = currentDrawdown(pts)!;
    expect(c.peak.date).toBe("2020-07-01");
    expect(c.pct).toBeCloseTo((100 / 126 - 1) * 100, 10);
  });
});

describe("moving average and volatility", () => {
  it("moving average is null until enough values", () => {
    const ma = movingAverage([1, 2, 3, 4, 5].map((v, i) => P(`2020-01-0${i + 1}`, v)), 3);
    expect(ma).toEqual([null, null, 2, 3, 4]);
  });

  it("constant growth has zero volatility; alternating moves have known volatility", () => {
    const flat = Array.from({ length: 30 }, (_, i) => P(`d${i}`, 100 * 1.001 ** i));
    expect(rollingVolatility(flat, 20).every((x) => x.vol < 1e-6)).toBe(true);
    const zig = Array.from({ length: 30 }, (_, i) => P(`d${i}`, i % 2 ? 101 : 100));
    const v = rollingVolatility(zig, 20);
    const r = Math.log(101 / 100);
    // returns alternate ±r: sample sd = r × sqrt(n/(n-1))
    expect(v[0].vol).toBeCloseTo(r * Math.sqrt(20 / 19) * Math.sqrt(252) * 100, 6);
  });
});

describe("what drove the move", () => {
  it("combines the USD move and the rupee move", () => {
    const e = explainMove(10, 5);
    expect(e.inr).toBeCloseTo(15.5, 10);
    expect(e.driver).toBe("both");
  });

  it("names the main driver", () => {
    expect(explainMove(20, 2).driver).toBe("metal");
    expect(explainMove(1, 8).driver).toBe("rupee");
    const off = explainMove(-10, 4);
    expect(off.driver).toBe("offset");
    expect(off.sentence).toMatch(/cushioned the fall/);
    expect(off.sentence).toMatch(/^Gold fell 10\.0% in dollars and the rupee weakened 4\.0%/);
    // a small opposite move doesn't make it a tug of war
    const small = explainMove(20, -1);
    expect(small.driver).toBe("metal");
    expect(small.sentence).toMatch(/Mostly the global gold price\. The rupee took a little away\./);
  });

  it("builds yearly drivers from market days", () => {
    const d = (date: string, xau: number, inr: number): MarketDay => ({ date, xauUsd: xau, xagUsd: null, usdInr: inr, source: "t", fetchedAt: "" });
    const days = [d("2024-12-31", 2000, 80), d("2025-12-31", 2200, 84)];
    const y = yearlyDrivers(days, "gold", "2026-01-05");
    const y25 = y.find((r) => r.year === 2025)!;
    expect(y25.usd).toBeCloseTo(10, 10);
    expect(y25.fx).toBeCloseTo(5, 10);
    expect(y25.inr).toBeCloseTo(15.5, 10);
    // INR series agrees with USD × FX
    const inr = yearlyReturns(priceSeries(days, "gold", "inr"));
    expect(inr[1].pct).toBeCloseTo(15.5, 8);
  });
});

describe("helpers", () => {
  it("rebases series to 100 on the first common date", () => {
    const rows = indexed({ a: [P("2020-01-01", 50), P("2020-01-02", 55)], b: [P("2020-01-02", 10), P("2020-01-03", 12)] }, "2020-01-01");
    expect(rows).toEqual([{ date: "2020-01-02", a: 100, b: 100 }]);
  });

  it("CAGR doubles over ~7.27 years at 10%", () => {
    expect(cagr([P("2010-01-01", 100), P("2020-01-01", 259.37)])!).toBeCloseTo(10, 1);
  });
});
