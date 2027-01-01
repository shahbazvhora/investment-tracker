import { summarize, type PortfolioSummary } from "./calc";
import { planCashFlows, planMetrics, type PlanMetrics } from "./sip";
import type { Holding, Metal, Plan, PlanEntry, RateEntry } from "./types";
import { spanDays, xirr, type CashFlow } from "./xirr";

export interface MetalTotals {
  pureGrams: number;
  marketValue: number;
  saleValue: number;
  paid: number;
  profitLoss: number;
  profitLossPct: number | null;
  /** Rupees sitting in plans, not yet metal. */
  rupeesHeld: number;
}

export interface FullSummary {
  holdings: PortfolioSummary;
  plans: PlanMetrics[];
  byMetal: Record<Metal, MetalTotals>;
  total: MetalTotals & {
    complete: boolean;
    /** Everything you paid, valued or not. */
    paidAll: number;
    unvaluedLabels: string[];
    xirr: number | null;
    xirrDays: number;
    /** Holdings left out of XIRR because they have no purchase date. */
    xirrExcluded: number;
  };
}

const emptyTotals = (): MetalTotals => ({ pureGrams: 0, marketValue: 0, saleValue: 0, paid: 0, profitLoss: 0, profitLossPct: null, rupeesHeld: 0 });

/**
 * Holdings + plans in one view. Metal converted out of a plan lives only in its holding
 * (the plan's balance drops by the same grams), so nothing is counted twice.
 */
export function fullSummary(
  holdings: Holding[], plans: Plan[], entries: PlanEntry[], rates: RateEntry[], deductionPct: number, today: string,
): FullSummary {
  const hs = summarize(holdings, rates, deductionPct);
  const pm = plans.map((p) => planMetrics(p, entries.filter((e) => e.planId === p.id), rates, today));
  const byMetal: Record<Metal, MetalTotals> = { gold: emptyTotals(), silver: emptyTotals() };
  const unvalued: string[] = [];

  for (const metal of ["gold", "silver"] as Metal[]) {
    const h = hs.byMetal[metal];
    const t = byMetal[metal];
    t.pureGrams = h.pureGrams;
    t.marketValue = h.marketValue;
    t.saleValue = h.saleValue;
    t.paid = h.valuedPaid;
  }
  for (const h of hs.total.unvalued) unvalued.push(`${h.name} (${h.purity})`);

  for (const m of pm) {
    const t = byMetal[m.plan.metal];
    t.pureGrams += m.pureGrams;
    t.rupeesHeld += m.ledger.rupees;
    if (m.marketValue === null) {
      unvalued.push(`${m.plan.name} (${m.plan.purity})`);
      continue;
    }
    t.marketValue += m.marketValue;
    t.saleValue += m.saleValue ?? m.marketValue;
    t.paid += m.openCost;
  }

  for (const t of Object.values(byMetal)) {
    t.profitLoss = t.marketValue - t.paid;
    t.profitLossPct = t.paid > 0 ? (t.profitLoss / t.paid) * 100 : null;
  }

  const total = emptyTotals();
  for (const t of Object.values(byMetal)) {
    total.pureGrams += t.pureGrams; total.marketValue += t.marketValue; total.saleValue += t.saleValue;
    total.paid += t.paid; total.rupeesHeld += t.rupeesHeld;
  }
  total.profitLoss = total.marketValue - total.paid;
  total.profitLossPct = total.paid > 0 ? (total.profitLoss / total.paid) * 100 : null;

  // Portfolio XIRR over dated, valued items only.
  const flows: CashFlow[] = [];
  let terminal = 0, excluded = 0;
  for (const v of hs.valuations) {
    if (v.marketValue === null) continue;
    if (!v.holding.purchaseDate) { excluded++; continue; }
    if (v.holding.totalPaid > 0) flows.push({ date: v.holding.purchaseDate, amount: -v.holding.totalPaid });
    terminal += v.marketValue;
  }
  for (const m of pm) {
    if (m.marketValue === null) continue;
    flows.push(...planCashFlows(m.ledger, 0, today));
    terminal += m.marketValue;
  }
  if (terminal > 0) flows.push({ date: today, amount: terminal });

  const paidAll = hs.total.totalPaid + pm.reduce((s, m) => s + m.openCost, 0);
  return {
    holdings: hs, plans: pm, byMetal,
    total: { ...total, complete: unvalued.length === 0, paidAll, unvaluedLabels: unvalued, xirr: xirr(flows), xirrDays: spanDays(flows), xirrExcluded: excluded },
  };
}
