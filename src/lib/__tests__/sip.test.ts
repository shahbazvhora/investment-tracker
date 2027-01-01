import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { TrackerDB } from "../db";
import { fullSummary } from "../portfolio";
import { convertToHolding, loadSample } from "../repo";
import { digitalPurchase, goalEstimate, maturityDate, planLedger, planMetrics, planSchedule } from "../sip";
import type { Plan, PlanEntry, RateEntry } from "../types";

const TODAY = "2027-01-01";

const plan = (p: Partial<Plan> = {}): Plan => ({
  id: "pl", profileId: "p1", kind: "jeweller", name: "Scheme", metal: "gold", purity: "22K",
  monthlyAmount: 10000, dayOfMonth: 5, startDate: "2026-07-05", tenureMonths: 11, defaultMode: "rupees",
  status: "active", createdAt: "", updatedAt: "", ...p,
});

let n = 0;
const entry = (p: Partial<PlanEntry>): PlanEntry => ({
  id: `e${++n}`, planId: "pl", profileId: "p1", type: "payment", date: "2026-07-05", amount: 10000, mode: "rupees", ...p,
});

const rate = (purity: RateEntry["purity"], price: number, metal: RateEntry["metal"] = "gold"): RateEntry => ({
  id: `r-${purity}`, metal, purity, pricePerGram: price, date: TODAY, recordedAt: `${TODAY}T05:00:00Z`, source: "manual",
});
const RATES = [rate("22K", 11535), rate("24K", 12584)];

describe("rupees vs grams", () => {
  it("keeps rupees held separate from grams, and never turns rupees into grams", () => {
    const es = [
      entry({ date: "2026-07-05" }),
      entry({ date: "2026-08-05" }),
      entry({ date: "2026-09-05", mode: "grams", grams: 0.8, rate: 12000, amount: 9600 }),
    ];
    const m = planMetrics(plan(), es, RATES, TODAY);
    expect(m.ledger.rupees).toBe(20000);
    expect(m.ledger.grams).toBe(0.8);
    expect(m.pureGrams).toBeCloseTo(0.8 * 22 / 24, 10);
    // value = 0.8 g × 22K rate + rupees as rupees
    expect(m.marketValue).toBeCloseTo(0.8 * 11535 + 20000, 6);
    expect(m.openCost).toBe(29600);
  });

  it("a rupees-only scheme has zero grams and its value is just the rupees", () => {
    const es = [entry({}), entry({ date: "2026-08-05" })];
    const m = planMetrics(plan(), es, [], TODAY);
    expect(m.ledger.grams).toBe(0);
    expect(m.pureGrams).toBe(0);
    expect(m.marketValue).toBe(20000); // no rate needed
    expect(m.avgCostPerGram).toBeNull();
  });

  it("grams with no rate for the plan's purity are not valued", () => {
    const m = planMetrics(plan({ purity: "18K" }), [entry({ mode: "grams", grams: 1, amount: 9000 })], RATES, TODAY);
    expect(m.marketValue).toBeNull();
    expect(m.profitLoss).toBeNull();
  });
});

describe("bonus", () => {
  it("adds value but not cost", () => {
    const es = [entry({}), entry({ type: "bonus", date: "2026-08-05", amount: 10000 })];
    const m = planMetrics(plan(), es, RATES, TODAY);
    expect(m.ledger.totalPaid).toBe(10000);
    expect(m.ledger.bonusReceived).toBe(10000);
    expect(m.marketValue).toBe(20000);
    expect(m.profitLoss).toBe(10000);
  });
});

describe("digital gold", () => {
  it("splits an all-in amount into GST and grams", () => {
    const d = digitalPurchase(10300, 12500);
    expect(d.gst).toBeCloseTo(300, 6);
    expect(d.grams).toBeCloseTo(0.8, 10);
  });

  it("average cost per gram includes GST; average buy rate does not", () => {
    const es = [
      entry({ mode: "grams", amount: 10300, grams: 0.8, rate: 12500, gst: 300 }),
      entry({ date: "2026-08-01", mode: "grams", amount: 10300, grams: 0.78125, rate: 12800, gst: 300 }),
    ];
    const m = planMetrics(plan({ kind: "digital", purity: "24K", defaultMode: "grams" }), es, RATES, TODAY);
    expect(m.avgCostPerGram).toBeCloseTo(20600 / 1.58125, 6);
    expect(m.avgBuyRate).toBeCloseTo((12500 * 0.8 + 12800 * 0.78125) / 1.58125, 6);
    expect(m.ledger.gstPaid).toBe(600);
  });

  it("sale value uses the app's sell rate, and is unknown without it", () => {
    const p = plan({ kind: "digital", purity: "24K", defaultMode: "grams" });
    const es = [entry({ mode: "grams", amount: 10300, grams: 0.8, rate: 12500 })];
    expect(planMetrics(p, es, RATES, TODAY).saleValue).toBeNull();
    const withSell = { ...p, appSellRate: { pricePerGram: 12200, date: TODAY, recordedAt: "" } };
    const m = planMetrics(withSell, es, RATES, TODAY);
    expect(m.marketValue).toBeCloseTo(0.8 * 12584, 6);
    expect(m.saleValue).toBeCloseTo(0.8 * 12200, 6);
  });

  it("selling part takes out a proportional share of cost", () => {
    const es = [
      entry({ mode: "grams", amount: 10000, grams: 1 }),
      entry({ date: "2026-08-01", type: "withdrawal", mode: "grams", grams: 0.25, amount: 3000 }),
    ];
    const m = planMetrics(plan({ kind: "digital", purity: "24K" }), es, RATES, TODAY);
    expect(m.ledger.grams).toBe(0.75);
    expect(m.openCost).toBe(7500);
    expect(m.realised).toBe(500);
  });
});

describe("XIRR", () => {
  it("is computed from dated payments and today's value", () => {
    const es = Array.from({ length: 12 }, (_, i) => entry({
      date: `2026-${String(i + 1).padStart(2, "0")}-01`, mode: "grams", grams: 1, amount: 10000,
    }));
    // 12 g worth 1,30,000 on 1 Jan 2027 → ~15.6%/yr
    const m = planMetrics(plan({ purity: "24K", startDate: "2026-01-01", tenureMonths: undefined }), es, [rate("24K", 130000 / 12)], TODAY);
    expect(m.xirr!).toBeGreaterThan(0.15);
    expect(m.xirr!).toBeLessThan(0.165);
    expect(m.xirrDays).toBe(365);
  });
});

describe("schedule", () => {
  it("marks paid, missed, due and upcoming months", () => {
    const es = [entry({ date: "2026-07-05" }), entry({ date: "2026-09-07" })];
    const s = planSchedule(plan(), es, TODAY);
    expect(s).toHaveLength(11);
    expect(s.slice(0, 7).map((m) => m.status)).toEqual(["paid", "missed", "paid", "missed", "missed", "missed", "due"]);
    expect(s[10]).toMatchObject({ month: "2027-05", status: "upcoming", index: 11 });
  });

  it("open-ended plans run two months past today", () => {
    const s = planSchedule(plan({ tenureMonths: undefined, startDate: "2026-11-01" }), [], TODAY);
    expect(s.map((m) => m.month)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02", "2027-03"]);
  });

  it("maturity = start + tenure", () => {
    expect(maturityDate(plan())).toBe("2027-06-05");
    expect(maturityDate(plan({ maturityDate: "2027-07-01" }))).toBe("2027-07-01");
    expect(maturityDate(plan({ tenureMonths: undefined }))).toBeNull();
  });
});

describe("goal", () => {
  it("estimates months to a goal if prices stay at today's rate", () => {
    const g = goalEstimate(50, 9.364, [plan({ monthlyAmount: 11535 })], RATES, TODAY);
    // 1 g of 22K a month = 0.9167 g pure/month; 40.636 g to go → 45 months
    expect(g.monthlyPureGrams).toBeCloseTo(22 / 24, 6);
    expect(g.months).toBe(45);
    expect(g.reachBy).toBe("2030-10");
  });

  it("cannot estimate without a rate", () => {
    const g = goalEstimate(50, 0, [plan({ purity: "18K" })], RATES, TODAY);
    expect(g.months).toBeNull();
    expect(g.missingRates).toHaveLength(1);
  });
});

describe("no double counting", () => {
  it("converting a jeweller scheme into jewellery moves value and cost to the holding", async () => {
    const db = new TrackerDB(`t-${Math.random()}`);
    const p = plan();
    await db.plans.add(p);
    await db.planEntries.bulkAdd([
      entry({ date: "2026-07-05" }), entry({ date: "2026-08-05" }),
      entry({ type: "bonus", date: "2026-09-05", amount: 10000 }),
    ]);
    const ledger = planLedger(await db.planEntries.toArray());
    expect(ledger.rupees).toBe(30000);

    await convertToHolding(db, p, {
      date: "2027-01-01", gramsOut: 0, rupeesOut: 30000, holdingName: "Bangle", form: "jewellery", purity: "22K",
      weightGrams: 2.4, extraPaid: 3000, closePlan: true,
    });

    const holdings = await db.holdings.toArray();
    expect(holdings[0]).toMatchObject({ totalPaid: 23000, origin: "jeweller-scheme", planId: "pl", weightGrams: 2.4 });
    const entries = await db.planEntries.toArray();
    const s = fullSummary(holdings, await db.plans.toArray(), entries, RATES, 5, TODAY);
    // Plan is empty; only the holding carries value.
    expect(s.plans[0].ledger.rupees).toBe(0);
    expect(s.plans[0].marketValue).toBe(0);
    expect(s.total.marketValue).toBeCloseTo(2.4 * 11535, 6);
    expect(s.total.paid).toBe(23000);
    expect((await db.plans.get("pl"))!.status).toBe("closed");
  });

  it("converting part of a digital balance to a coin keeps grams in one place", async () => {
    const db = new TrackerDB(`t-${Math.random()}`);
    const p = plan({ kind: "digital", purity: "24K", defaultMode: "grams", tenureMonths: undefined });
    await db.plans.add(p);
    await db.planEntries.add(entry({ mode: "grams", grams: 2, amount: 24000 }));
    await convertToHolding(db, p, {
      date: "2027-01-01", gramsOut: 1, rupeesOut: 0, holdingName: "1 g coin", form: "coin", purity: "24K",
      weightGrams: 1, extraPaid: 0, closePlan: false,
    });
    const s = fullSummary(await db.holdings.toArray(), [p], await db.planEntries.toArray(), RATES, 5, TODAY);
    expect(s.byMetal.gold.pureGrams).toBeCloseTo(2, 10);
    expect(s.total.paid).toBeCloseTo(24000, 6);
    expect(s.total.marketValue).toBeCloseTo(2 * 12584, 6);
  });
});

describe("sample data", () => {
  it("splits ₹20,000/month across a jeweller scheme and a digital plan", async () => {
    const db = new TrackerDB(`t-${Math.random()}`);
    await loadSample(db);
    const plans = await db.plans.toArray();
    expect(plans.reduce((s, p) => s + p.monthlyAmount, 0)).toBe(20000);
    const s = fullSummary(await db.holdings.toArray(), plans, await db.planEntries.toArray(), await db.rates.toArray(), 5, TODAY);
    const j = s.plans.find((m) => m.plan.kind === "jeweller")!;
    expect(j.ledger.rupees).toBe(60000);
    expect(j.pureGrams).toBe(0);
    const d = s.plans.find((m) => m.plan.kind === "digital")!;
    expect(d.ledger.grams).toBeCloseTo(0.7715, 4);
    expect(d.saleValue).toBeNull(); // no app sell rate invented
  });
});
