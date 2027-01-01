import { purityInfo } from "./purity";
import type { Holding, Metal, Purity, RateEntry } from "./types";

/** Pure metal content. Gold: weight x karat / 24. Silver: weight x fineness / 1000. */
export function pureGrams(weightGrams: number, purity: Purity): number {
  return weightGrams * purityInfo(purity).fraction;
}

/**
 * Market value = weight x the rate for that SAME purity.
 * The rate must be quoted for `purity`; we never price 22K weight with a 24K rate.
 */
export function marketValue(weightGrams: number, rate: Pick<RateEntry, "purity" | "pricePerGram">, purity: Purity): number {
  if (rate.purity !== purity) {
    throw new Error(`Rate is for ${rate.purity} but holding is ${purity}. Rates must match purity.`);
  }
  return weightGrams * rate.pricePerGram;
}

/** What you would likely get when selling, after the buyer's deduction. */
export function saleValue(market: number, deductionPct: number): number {
  const pct = Math.min(Math.max(deductionPct, 0), 100);
  return market * (1 - pct / 100);
}

export function profitLoss(value: number, totalPaid: number): { amount: number; pct: number | null } {
  const amount = value - totalPaid;
  return { amount, pct: totalPaid > 0 ? (amount / totalPaid) * 100 : null };
}

/** The rate per gram (of this purity) at which the holding's market value equals what you paid. */
export function breakEvenRate(totalPaid: number, weightGrams: number): number | null {
  return weightGrams > 0 ? totalPaid / weightGrams : null;
}

// ---------- Rates ----------

function rateOrder(a: RateEntry, b: RateEntry): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  return a.recordedAt < b.recordedAt ? -1 : a.recordedAt > b.recordedAt ? 1 : 0;
}

/** Latest rate for exactly this metal and purity, or null. Never falls back to another purity. */
export function latestRate(rates: RateEntry[], metal: Metal, purity: Purity): RateEntry | null {
  let best: RateEntry | null = null;
  for (const r of rates) {
    if (r.metal !== metal || r.purity !== purity) continue;
    if (!best || rateOrder(best, r) < 0) best = r;
  }
  return best;
}

export interface DailyChange {
  latest: RateEntry;
  previous: RateEntry | null;
  change: number | null;
  changePct: number | null;
}

/** Change between the latest rate and the latest rate from an earlier day. */
export function dailyChange(rates: RateEntry[], metal: Metal, purity: Purity): DailyChange | null {
  const latest = latestRate(rates, metal, purity);
  if (!latest) return null;
  const earlier = rates.filter((r) => r.metal === metal && r.purity === purity && r.date < latest.date);
  const previous = earlier.length ? earlier.reduce((a, b) => (rateOrder(a, b) < 0 ? b : a)) : null;
  if (!previous) return { latest, previous: null, change: null, changePct: null };
  const change = latest.pricePerGram - previous.pricePerGram;
  return { latest, previous, change, changePct: (change / previous.pricePerGram) * 100 };
}

export function isStale(rate: RateEntry, now: Date, staleAfterHours: number): boolean {
  const recorded = new Date(rate.recordedAt).getTime();
  return now.getTime() - recorded > staleAfterHours * 3600_000;
}

// ---------- Holdings & portfolio ----------

export interface HoldingValuation {
  holding: Holding;
  pureGrams: number;
  rate: RateEntry | null;
  /** null when no rate exists for this purity: we never guess. */
  marketValue: number | null;
  saleValue: number | null;
  saleDeductionPct: number;
  profitLoss: number | null;
  profitLossPct: number | null;
  breakEvenRate: number | null;
}

export function valueHolding(holding: Holding, rates: RateEntry[], defaultDeductionPct: number): HoldingValuation {
  const rate = latestRate(rates, holding.metal, holding.purity);
  const deduction = holding.saleDeductionPct ?? defaultDeductionPct;
  const market = rate ? marketValue(holding.weightGrams, rate, holding.purity) : null;
  const pl = market !== null ? profitLoss(market, holding.totalPaid) : null;
  return {
    holding,
    pureGrams: pureGrams(holding.weightGrams, holding.purity),
    rate,
    marketValue: market,
    saleValue: market !== null ? saleValue(market, deduction) : null,
    saleDeductionPct: deduction,
    profitLoss: pl?.amount ?? null,
    profitLossPct: pl?.pct ?? null,
    breakEvenRate: breakEvenRate(holding.totalPaid, holding.weightGrams),
  };
}

export interface MetalSummary {
  metal: Metal;
  count: number;
  weightGrams: number;
  pureGrams: number;
  totalPaid: number;
  /** Sum over holdings that have a rate. */
  marketValue: number;
  saleValue: number;
  /** Paid amount for the holdings that could be valued, so P/L compares like with like. */
  valuedPaid: number;
  profitLoss: number;
  profitLossPct: number | null;
  /** Holdings that could not be valued because their purity has no rate. */
  unvalued: Holding[];
}

export interface PortfolioSummary {
  valuations: HoldingValuation[];
  byMetal: Record<Metal, MetalSummary>;
  total: Omit<MetalSummary, "metal" | "pureGrams" | "weightGrams"> & { complete: boolean };
}

function emptyMetal(metal: Metal): MetalSummary {
  return {
    metal, count: 0, weightGrams: 0, pureGrams: 0, totalPaid: 0, marketValue: 0, saleValue: 0,
    valuedPaid: 0, profitLoss: 0, profitLossPct: null, unvalued: [],
  };
}

export function summarize(holdings: Holding[], rates: RateEntry[], defaultDeductionPct: number): PortfolioSummary {
  const valuations = holdings.map((h) => valueHolding(h, rates, defaultDeductionPct));
  const byMetal: Record<Metal, MetalSummary> = { gold: emptyMetal("gold"), silver: emptyMetal("silver") };
  for (const v of valuations) {
    const m = byMetal[v.holding.metal];
    m.count++;
    m.weightGrams += v.holding.weightGrams;
    m.pureGrams += v.pureGrams;
    m.totalPaid += v.holding.totalPaid;
    if (v.marketValue === null) {
      m.unvalued.push(v.holding);
    } else {
      m.marketValue += v.marketValue;
      m.saleValue += v.saleValue ?? 0;
      m.valuedPaid += v.holding.totalPaid;
    }
  }
  for (const m of Object.values(byMetal)) {
    m.profitLoss = m.marketValue - m.valuedPaid;
    m.profitLossPct = m.valuedPaid > 0 ? (m.profitLoss / m.valuedPaid) * 100 : null;
  }
  const g = byMetal.gold, s = byMetal.silver;
  const valuedPaid = g.valuedPaid + s.valuedPaid;
  const profit = g.profitLoss + s.profitLoss;
  return {
    valuations,
    byMetal,
    total: {
      count: g.count + s.count,
      totalPaid: g.totalPaid + s.totalPaid,
      marketValue: g.marketValue + s.marketValue,
      saleValue: g.saleValue + s.saleValue,
      valuedPaid,
      profitLoss: profit,
      profitLossPct: valuedPaid > 0 ? (profit / valuedPaid) * 100 : null,
      unvalued: [...g.unvalued, ...s.unvalued],
      complete: g.unvalued.length + s.unvalued.length === 0,
    },
  };
}

/** GST included in an all-in price, e.g. 3% on gold: total x 3 / 103. */
export function gstIncluded(total: number, gstPct = 3): number {
  return (total * gstPct) / (100 + gstPct);
}
