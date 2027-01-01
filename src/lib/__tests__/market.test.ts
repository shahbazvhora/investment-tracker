import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { TrackerDB, marketStore } from "../db";
import {
  TROY_OZ_GRAMS, backfillStep, nextBackfillRange, dayOnOrBefore, intlDailyChange, intlForPurity, intlPerGram, parseFrankfurter,
  retailEstimate, syncRecent, validRange, type FrankfurterRow, type MarketDay,
} from "../market";
import type { RateEntry } from "../types";

const NOW = "2027-01-01T06:00:00.000Z";

// Rows as Frankfurter returns them (base USD; XAU/XAG quoted as ounces per dollar).
const rows = (date: string, inr: number, xauUsd: number, xagUsd?: number): FrankfurterRow[] => [
  { date, base: "USD", quote: "INR", rate: inr },
  { date, base: "USD", quote: "XAU", rate: 1 / xauUsd },
  ...(xagUsd ? [{ date, base: "USD", quote: "XAG", rate: 1 / xagUsd }] : []),
];

const day = (date: string, xauUsd: number | null, usdInr: number | null, xagUsd: number | null = null): MarketDay => ({
  date, xauUsd, xagUsd, usdInr, source: "Frankfurter", fetchedAt: NOW,
});

describe("parsing", () => {
  it("inverts ounces-per-dollar into dollars per ounce and groups by day", () => {
    const d = parseFrankfurter([...rows("2026-12-31", 93, 3600, 60), ...rows("2026-12-30", 92.5, 3550)], NOW);
    expect(d.map((x) => x.date)).toEqual(["2026-12-30", "2026-12-31"]);
    expect(d[1].xauUsd).toBeCloseTo(3600, 6);
    expect(d[1].xagUsd).toBeCloseTo(60, 6);
    expect(d[0].xagUsd).toBeNull(); // missing stays missing
    expect(d[1].source).toBe("Frankfurter");
  });

  it("drops weekends instead of keeping repeated values", () => {
    // 2026-12-05 is a Saturday, 2026-12-06 a Sunday.
    const d = parseFrankfurter([...rows("2026-12-04", 92.8, 3690), ...rows("2026-12-05", 92.8, 3690), ...rows("2026-12-06", 92.8, 3690)], NOW);
    expect(d.map((x) => x.date)).toEqual(["2026-12-04"]);
  });

  it("ignores bad rows", () => {
    const d = parseFrankfurter([{ date: "2026-12-31", base: "EUR", quote: "INR", rate: 100 }, { date: "2026-12-31", base: "USD", quote: "INR", rate: 0 }], NOW);
    expect(d).toEqual([]);
  });
});

describe("conversion", () => {
  it("international INR per gram = USD/oz × INR/USD ÷ 31.1035", () => {
    const d = day("2026-12-31", 3557.46, 93.55);
    expect(intlPerGram(d, "gold")).toBeCloseTo((3557.46 * 93.55) / TROY_OZ_GRAMS, 8);
    expect(intlPerGram(d, "silver")).toBeNull();
  });

  it("scales by purity for comparison only", () => {
    const d = day("2026-12-31", 3110.34768, 100);
    expect(intlForPurity(d, "gold", "24K")).toBeCloseTo(10000, 6);
    expect(intlForPurity(d, "gold", "22K")).toBeCloseTo(10000 * 22 / 24, 6);
  });

  it("finds the latest day with data on or before a date", () => {
    const days = [day("2026-12-29", 3500, 92), day("2026-12-30", null, 92), day("2026-12-31", 3600, 93)];
    expect(dayOnOrBefore(days, "2026-12-30", "gold")!.date).toBe("2026-12-29");
  });

  it("daily change compares with the previous trading day", () => {
    const days = [day("2026-12-30", 3500, 92), day("2026-12-31", 3535, 92)];
    const c = intlDailyChange(days, "gold")!;
    expect(c.changePct).toBeCloseTo(1, 6);
  });
});

describe("retail estimate", () => {
  const rate: RateEntry = { id: "r", metal: "gold", purity: "22K", pricePerGram: 11535, date: "2026-12-30", recordedAt: NOW, source: "manual" };

  it("moves your last retail rate by the international change, and reports the premium", () => {
    const days = [day("2026-12-30", 3500, 92), day("2026-12-31", 3570, 92)];
    const e = retailEstimate(rate, days)!;
    expect(e.movePct).toBeCloseTo(2, 6);
    expect(e.estimate).toBeCloseTo(11535 * 1.02, 6);
    const intl22 = (3500 * 92) / TROY_OZ_GRAMS * 22 / 24;
    expect(e.premiumPct).toBeCloseTo((11535 / intl22 - 1) * 100, 6);
  });

  it("has no move when there is no newer international data", () => {
    const e = retailEstimate(rate, [day("2026-12-30", 3500, 92)])!;
    expect(e.movePct).toBe(0);
    expect(e.estimate).toBe(11535);
  });

  it("is null without international data for that day", () => {
    expect(retailEstimate(rate, [day("2026-12-31", 3500, 92)])).toBeNull();
  });
});

describe("sync", () => {
  const makeFetcher = (calls: [string, string][], fail = false) => async (from: string, to: string) => {
    calls.push([from, to]);
    if (fail) throw new Error("down");
    const out: FrankfurterRow[] = [];
    for (let t = Date.parse(from); t <= Date.parse(to); t += 86400000) out.push(...rows(new Date(t).toISOString().slice(0, 10), 93, 3600, 60));
    return out;
  };

  it("first sync loads the last 400 days, later syncs only the gap", async () => {
    const db = new TrackerDB(`m-${Math.random()}`);
    const calls: [string, string][] = [];
    await syncRecent(marketStore(db), makeFetcher(calls), "2027-01-01");
    expect(calls[0]).toEqual(["2025-11-27", "2027-01-01"]);
    const n = await db.market.count();
    expect(n).toBeGreaterThan(270); // weekdays only
    await syncRecent(marketStore(db), makeFetcher(calls), "2027-01-05");
    expect(calls[1]).toEqual(["2026-12-29", "2027-01-05"]);
  });

  it("a failed sync throws and keeps the saved data", async () => {
    const db = new TrackerDB(`m-${Math.random()}`);
    await syncRecent(marketStore(db), makeFetcher([]), "2027-01-01");
    const before = await db.market.count();
    await expect(syncRecent(marketStore(db), makeFetcher([], true), "2027-01-02")).rejects.toThrow("down");
    expect(await db.market.count()).toBe(before);
  });

  it("backfills in fixed blocks: rest of the year, whole years, then 5-year blocks before 2021", () => {
    expect(nextBackfillRange("2025-11-27")).toEqual({ from: "2025-01-01", to: "2025-11-26" });
    expect(nextBackfillRange("2025-01-02")).toEqual({ from: "2024-01-01", to: "2024-12-31" });
    expect(nextBackfillRange("2021-01-04")).toEqual({ from: "2016-01-01", to: "2020-12-31" });
    expect(nextBackfillRange("2016-01-04")).toEqual({ from: "2011-01-01", to: "2015-12-31" });
    expect(nextBackfillRange("1996-01-02")).toEqual({ from: "1991-01-01", to: "1995-12-31" });
    expect(nextBackfillRange("1991-01-02")).toBeNull();
    expect(nextBackfillRange(null)).toBeNull();
  });

  it("backfill steps stop once 1991 is reached", async () => {
    const db = new TrackerDB(`m-${Math.random()}`);
    await db.market.put(day("1998-03-02", 300, 40));
    const calls: [string, string][] = [];
    expect(await backfillStep(marketStore(db), makeFetcher(calls))).toBe(true);
    expect(calls[0]).toEqual(["1998-01-01", "1998-03-01"]);
    expect(await backfillStep(marketStore(db), makeFetcher(calls))).toBe(true);
    expect(calls[1]).toEqual(["1996-01-01", "1997-12-31"]);
    expect(await backfillStep(marketStore(db), makeFetcher(calls))).toBe(false);
    expect(calls[2]).toEqual(["1991-01-01", "1995-12-31"]);
    expect(await backfillStep(marketStore(db), makeFetcher(calls))).toBe(false);
    expect(calls).toHaveLength(3);
  });
});

describe("API range validation", () => {
  it("accepts valid ranges and rejects bad ones", () => {
    expect(validRange("2026-01-01", "2026-12-31")).toBeNull();
    expect(validRange("2026-12-31", "2026-01-01")).toMatch(/before/);
    expect(validRange("1980-01-01", "1980-02-01")).toMatch(/1991/);
    expect(validRange("2016-01-01", "2020-12-31")).toBeNull();
    expect(validRange("2010-01-01", "2026-01-01")).toMatch(/too long/);
    expect(validRange(null, "2026-01-01")).toMatch(/yyyy-mm-dd/);
  });
});
