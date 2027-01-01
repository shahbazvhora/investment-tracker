import { describe, expect, it } from "vitest";
import {
  breakEvenRate, dailyChange, gstIncluded, isStale, latestRate, marketValue, profitLoss, pureGrams,
  saleValue, summarize, valueHolding,
} from "../calc";
import { formatINR, formatNumberIN, formatPct } from "../format";
import type { Holding, RateEntry } from "../types";

const rate = (p: Partial<RateEntry>): RateEntry => ({
  id: Math.random().toString(36), metal: "gold", purity: "22K", pricePerGram: 11535,
  date: "2027-01-01", recordedAt: "2027-01-01T05:00:00.000Z", source: "manual", ...p,
});

const holding = (p: Partial<Holding> = {}): Holding => ({
  id: "h1", profileId: "p1", metal: "gold", purity: "22K", form: "jewellery", name: "Chain",
  weightGrams: 10.215, totalPaid: 140000, origin: "purchase",
  createdAt: "2027-01-01T00:00:00Z", updatedAt: "2027-01-01T00:00:00Z", ...p,
});

const rates: RateEntry[] = [rate({}), rate({ purity: "24K", pricePerGram: 12584 })];

describe("brief test cases", () => {
  it("10.215 g of 22K = 9.364 g pure", () => {
    expect(pureGrams(10.215, "22K").toFixed(3)).toBe("9.364");
  });

  it("10.215 g of 22K = ₹1,17,830 at ₹11,535/g", () => {
    const v = marketValue(10.215, { purity: "22K", pricePerGram: 11535 }, "22K");
    expect(formatNumberIN(v)).toBe("1,17,830");
    expect(formatINR(v)).toBe("₹1,17,830");
  });

  it("profit/loss against ₹1,40,000 = −₹22,170 (−15.8%)", () => {
    const v = marketValue(10.215, { purity: "22K", pricePerGram: 11535 }, "22K");
    const pl = profitLoss(v, 140000);
    expect(formatINR(pl.amount)).toBe("−₹22,170");
    expect(formatPct(pl.pct!)).toBe("−15.8%");
  });

  it("break-even rate = total paid / weight", () => {
    expect(breakEvenRate(140000, 10.215)!.toFixed(2)).toBe("13705.34");
    expect(breakEvenRate(1000, 0)).toBeNull();
  });
});

describe("purity rules", () => {
  it("never applies a 24K rate to 22K weight", () => {
    expect(() => marketValue(10, { purity: "24K", pricePerGram: 12584 }, "22K")).toThrow(/must match/);
  });

  it("values a holding with the rate of its own purity only", () => {
    const v = valueHolding(holding(), rates, 5);
    expect(v.rate?.purity).toBe("22K");
    expect(Math.round(v.marketValue!)).toBe(117830);
  });

  it("does not fall back to another purity when a rate is missing", () => {
    const v = valueHolding(holding({ purity: "18K" }), rates, 5);
    expect(v.rate).toBeNull();
    expect(v.marketValue).toBeNull();
    expect(v.profitLoss).toBeNull();
  });

  it("computes silver fineness", () => {
    expect(pureGrams(100, "925")).toBeCloseTo(92.5, 10);
    expect(pureGrams(18, "18K")).toBeCloseTo(13.5, 10);
  });
});

describe("sale value", () => {
  it("applies the editable deduction", () => {
    expect(saleValue(100000, 5)).toBe(95000);
    expect(saleValue(100000, 0)).toBe(100000);
    expect(saleValue(100000, 150)).toBe(0);
  });

  it("uses the holding override before the profile default", () => {
    expect(valueHolding(holding(), rates, 5).saleDeductionPct).toBe(5);
    expect(valueHolding(holding({ saleDeductionPct: 8 }), rates, 5).saleDeductionPct).toBe(8);
  });

  it("keeps market value and sale value separate", () => {
    const v = valueHolding(holding(), rates, 10);
    expect(Math.round(v.marketValue!)).toBe(117830);
    expect(Math.round(v.saleValue!)).toBe(106047);
  });
});

describe("rates", () => {
  const history = [
    rate({ date: "2026-12-30", pricePerGram: 11400 }),
    rate({ date: "2026-12-31", pricePerGram: 11500, recordedAt: "2026-12-31T05:00:00Z" }),
    rate({ date: "2026-12-31", pricePerGram: 11480, recordedAt: "2026-12-31T10:00:00Z" }),
    rate({ date: "2027-01-01", pricePerGram: 11535 }),
    rate({ date: "2027-01-02", purity: "24K", pricePerGram: 99999 }),
  ];

  it("picks the latest rate by date, then time saved", () => {
    expect(latestRate(history, "gold", "22K")!.pricePerGram).toBe(11535);
    expect(latestRate(history.slice(0, 3), "gold", "22K")!.pricePerGram).toBe(11480);
    expect(latestRate(history, "silver", "999")).toBeNull();
  });

  it("daily change compares with the last rate of an earlier day", () => {
    const d = dailyChange(history, "gold", "22K")!;
    expect(d.previous!.pricePerGram).toBe(11480);
    expect(d.change).toBe(55);
    expect(d.changePct!.toFixed(2)).toBe("0.48");
  });

  it("daily change is null when there is no earlier day", () => {
    const d = dailyChange([rate({})], "gold", "22K")!;
    expect(d.previous).toBeNull();
    expect(d.change).toBeNull();
  });

  it("flags stale rates", () => {
    const r = rate({ recordedAt: "2027-01-01T00:00:00Z" });
    expect(isStale(r, new Date("2027-01-01T23:00:00Z"), 24)).toBe(false);
    expect(isStale(r, new Date("2027-01-02T01:00:00Z"), 24)).toBe(true);
  });
});

describe("portfolio summary", () => {
  it("adds gold and silver, and marks holdings without a rate as unvalued", () => {
    const hs = [
      holding(),
      holding({ id: "h2", metal: "silver", purity: "999", weightGrams: 100, totalPaid: 9000 }),
    ];
    const s = summarize(hs, rates, 5);
    expect(s.byMetal.gold.pureGrams.toFixed(3)).toBe("9.364");
    expect(s.byMetal.silver.pureGrams.toFixed(1)).toBe("99.9");
    expect(s.total.complete).toBe(false);
    expect(s.total.unvalued.map((h) => h.id)).toEqual(["h2"]);
    // P/L only compares holdings that could be valued.
    expect(Math.round(s.total.profitLoss)).toBe(-22170);
    expect(s.total.totalPaid).toBe(149000);
  });

  it("values silver once its rate exists", () => {
    const hs = [holding({ metal: "silver", purity: "999", weightGrams: 1000, totalPaid: 90000 })];
    const s = summarize(hs, [...rates, rate({ metal: "silver", purity: "999", pricePerGram: 95 })], 5);
    expect(s.total.complete).toBe(true);
    expect(s.total.marketValue).toBe(95000);
    expect(s.total.profitLoss).toBe(5000);
  });
});

describe("GST helper", () => {
  it("extracts 3% GST from an all-in price", () => {
    expect(gstIncluded(103000)).toBeCloseTo(3000, 6);
  });
});
