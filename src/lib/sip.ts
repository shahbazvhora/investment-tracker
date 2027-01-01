import { latestRate } from "./calc";
import { purityInfo } from "./purity";
import type { Plan, PlanEntry, RateEntry } from "./types";
import { spanDays, xirr, type CashFlow } from "./xirr";

const EPS = 1e-9;

export function sortEntries(entries: PlanEntry[]): PlanEntry[] {
  const order = { payment: 0, bonus: 1, withdrawal: 2 } as const;
  return [...entries].sort((a, b) => (a.date === b.date ? order[a.type] - order[b.type] : a.date < b.date ? -1 : 1));
}

export interface LedgerRow {
  entry: PlanEntry;
  /** Cost basis removed by a withdrawal (proportional to what was taken out). */
  costOut: number;
  /** Balances after this entry. */
  grams: number;
  rupees: number;
}

export interface PlanLedger {
  rows: LedgerRow[];
  /** Metal booked and still in the plan. */
  grams: number;
  /** Rupees paid but not yet turned into metal. Never shown as grams. */
  rupees: number;
  /** Cost basis of the grams and rupees still in the plan. */
  gramsCost: number;
  rupeesCost: number;
  /** All rupees you paid in (cash out of your pocket). */
  totalPaid: number;
  gstPaid: number;
  bonusReceived: number;
  /** Payments booked in grams: rupees and grams, for average cost. */
  bookedPaid: number;
  bookedGrams: number;
  /** Sum of rate × grams for payments that have a rate (pre-GST). */
  bookedRateValue: number;
  bookedRateGrams: number;
  /** Cash received from sales. */
  cashReceived: number;
  /** Cost basis of everything taken out (sold or converted). */
  costOutTotal: number;
  /** Cost basis moved into holdings by conversions. */
  costConverted: number;
  payments: number;
}

/**
 * Walks entries in date order and keeps two separate pots:
 * grams (metal booked) and rupees (money held). Each pot tracks its own cost so that a
 * withdrawal takes out a proportional share of cost.
 */
export function planLedger(entries: PlanEntry[]): PlanLedger {
  const L: PlanLedger = {
    rows: [], grams: 0, rupees: 0, gramsCost: 0, rupeesCost: 0, totalPaid: 0, gstPaid: 0, bonusReceived: 0,
    bookedPaid: 0, bookedGrams: 0, bookedRateValue: 0, bookedRateGrams: 0, cashReceived: 0, costOutTotal: 0,
    costConverted: 0, payments: 0,
  };
  for (const e of sortEntries(entries)) {
    let costOut = 0;
    if (e.type === "payment") {
      L.totalPaid += e.amount;
      L.payments++;
      L.gstPaid += e.gst ?? 0;
      if (e.mode === "grams") {
        const g = e.grams ?? 0;
        L.grams += g; L.gramsCost += e.amount;
        L.bookedPaid += e.amount; L.bookedGrams += g;
        if (e.rate) { L.bookedRateValue += e.rate * g; L.bookedRateGrams += g; }
      } else {
        L.rupees += e.amount; L.rupeesCost += e.amount;
      }
    } else if (e.type === "bonus") {
      L.bonusReceived += e.amount;
      if (e.mode === "grams") L.grams += e.grams ?? 0;
      else L.rupees += e.amount;
    } else {
      const gOut = Math.min(e.grams ?? 0, L.grams);
      const rOut = Math.min(e.rupeesOut ?? 0, L.rupees);
      const cg = L.grams > EPS ? (L.gramsCost * gOut) / L.grams : 0;
      const cr = L.rupees > EPS ? (L.rupeesCost * rOut) / L.rupees : 0;
      L.grams -= gOut; L.gramsCost -= cg;
      L.rupees -= rOut; L.rupeesCost -= cr;
      if (L.grams < EPS) { L.grams = 0; L.gramsCost = 0; }
      if (L.rupees < EPS) { L.rupees = 0; L.rupeesCost = 0; }
      costOut = cg + cr;
      L.costOutTotal += costOut;
      L.cashReceived += e.amount;
      if (e.holdingId) L.costConverted += costOut;
    }
    L.rows.push({ entry: e, costOut, grams: L.grams, rupees: L.rupees });
  }
  return L;
}

/**
 * Cost basis that a withdrawal would remove right now (used to pre-fill a converted holding's cost).
 */
export function costOfWithdrawal(entries: PlanEntry[], grams: number, rupees: number): number {
  const L = planLedger(entries);
  const g = Math.min(grams, L.grams), r = Math.min(rupees, L.rupees);
  return (L.grams > EPS ? (L.gramsCost * g) / L.grams : 0) + (L.rupees > EPS ? (L.rupeesCost * r) / L.rupees : 0);
}

export interface PlanMetrics {
  plan: Plan;
  ledger: PlanLedger;
  pureGrams: number;
  rate: RateEntry | null;
  /** Value of grams at the Indian retail rate for the same purity (null if no rate and grams > 0). */
  metalValue: number | null;
  /** metalValue + rupees held. */
  marketValue: number | null;
  /**
   * Digital: grams × the app's sell rate + rupees. Jeweller: same as market value
   * (redeemed as jewellery at the shop's rate, before making charges).
   */
  saleValue: number | null;
  /** Cost basis still in the plan. */
  openCost: number;
  profitLoss: number | null;
  profitLossPct: number | null;
  /** All-in cost per gram of the grams you bought (includes GST). */
  avgCostPerGram: number | null;
  /** Average buy rate before GST, where the rate was recorded. */
  avgBuyRate: number | null;
  /** Realised gain on metal you sold for cash. */
  realised: number;
  xirr: number | null;
  /** Days of history behind the XIRR. */
  xirrDays: number;
}

export function planMetrics(plan: Plan, entries: PlanEntry[], rates: RateEntry[], today: string): PlanMetrics {
  const ledger = planLedger(entries);
  const rate = latestRate(rates, plan.metal, plan.purity);
  const metalValue = ledger.grams > EPS ? (rate ? ledger.grams * rate.pricePerGram : null) : 0;
  const marketValue = metalValue === null ? null : metalValue + ledger.rupees;
  let saleValue: number | null = marketValue;
  if (plan.kind === "digital" && ledger.grams > EPS) {
    saleValue = plan.appSellRate ? ledger.grams * plan.appSellRate.pricePerGram + ledger.rupees : null;
  }
  const openCost = ledger.gramsCost + ledger.rupeesCost;
  const pl = marketValue === null ? null : marketValue - openCost;
  const cashSold = ledger.rows
    .filter((r) => r.entry.type === "withdrawal" && !r.entry.holdingId)
    .reduce((s, r) => s + r.entry.amount - r.costOut, 0);
  const flows = marketValue === null ? [] : planCashFlows(ledger, marketValue, today);
  return {
    plan, ledger, rate,
    pureGrams: ledger.grams * purityInfo(plan.purity).fraction,
    metalValue, marketValue, saleValue, openCost,
    profitLoss: pl,
    profitLossPct: pl !== null && openCost > 0 ? (pl / openCost) * 100 : null,
    avgCostPerGram: ledger.bookedGrams > EPS ? ledger.bookedPaid / ledger.bookedGrams : null,
    avgBuyRate: ledger.bookedRateGrams > EPS ? ledger.bookedRateValue / ledger.bookedRateGrams : null,
    realised: cashSold,
    xirr: marketValue === null ? null : xirr(flows),
    xirrDays: spanDays(flows),
  };
}

/**
 * Cash flows for XIRR: payments out (−), cash from sales in (+), conversions into holdings at cost (+),
 * and today's value of what is left (+). Bonuses are not cash you paid, so they only show up in value.
 */
export function planCashFlows(ledger: PlanLedger, valueNow: number, today: string): CashFlow[] {
  const flows: CashFlow[] = [];
  for (const r of ledger.rows) {
    if (r.entry.type === "payment") flows.push({ date: r.entry.date, amount: -r.entry.amount });
    else if (r.entry.type === "withdrawal") {
      const v = r.entry.holdingId ? r.costOut : r.entry.amount;
      if (v > 0) flows.push({ date: r.entry.date, amount: v });
    }
  }
  if (valueNow > 0) flows.push({ date: today, amount: valueNow });
  return flows;
}

// ---------- Schedule / calendar ----------

export type DueStatus = "paid" | "missed" | "due" | "upcoming";

export interface ScheduleMonth {
  /** yyyy-mm */
  month: string;
  /** yyyy-mm-dd */
  dueDate: string;
  index: number;
  status: DueStatus;
  paid: number;
  entries: PlanEntry[];
}

function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

export function addMonthsToDate(iso: string, n: number): string {
  const ym = addMonths(iso.slice(0, 7), n);
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(Math.min(Number(iso.slice(8, 10)), last)).padStart(2, "0")}`;
}

function monthsBetween(a: string, b: string): number {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
}

/**
 * Month-by-month instalments. Jeweller schemes run for tenureMonths; open-ended plans run to
 * `ahead` months past today. A month counts as paid if any payment is dated in it.
 */
export function planSchedule(plan: Plan, entries: PlanEntry[], today: string, ahead = 2): ScheduleMonth[] {
  const start = plan.startDate.slice(0, 7);
  const thisMonth = today.slice(0, 7);
  const count = plan.tenureMonths ?? Math.max(monthsBetween(start, thisMonth) + 1 + ahead, 1);
  const payments = entries.filter((e) => e.type === "payment");
  const out: ScheduleMonth[] = [];
  for (let i = 0; i < count; i++) {
    const month = addMonths(start, i);
    const dueDate = `${month}-${String(Math.min(plan.dayOfMonth, 28)).padStart(2, "0")}`;
    const es = payments.filter((e) => e.date.slice(0, 7) === month);
    const paid = es.reduce((s, e) => s + e.amount, 0);
    let status: DueStatus;
    if (paid > 0) status = "paid";
    else if (month < thisMonth) status = "missed";
    else if (month === thisMonth) status = "due";
    else status = "upcoming";
    if (plan.status === "closed" && status !== "paid") continue;
    out.push({ month, dueDate, index: i + 1, status, paid, entries: es });
  }
  return out;
}

export function maturityDate(plan: Plan): string | null {
  if (plan.maturityDate) return plan.maturityDate;
  if (!plan.tenureMonths) return null;
  return addMonthsToDate(`${plan.startDate.slice(0, 7)}-${String(Math.min(plan.dayOfMonth, 28)).padStart(2, "0")}`, plan.tenureMonths);
}

// ---------- Goal ----------

export interface GoalEstimate {
  goal: number;
  current: number;
  remaining: number;
  /** Pure grams added per month by active plans at today's rates. */
  monthlyPureGrams: number | null;
  months: number | null;
  /** yyyy-mm */
  reachBy: string | null;
  /** Plans without a rate for their purity (can't be estimated). */
  missingRates: Plan[];
}

/**
 * Months to reach a pure-gram goal if active plans keep going and prices stay at today's rate.
 * Digital purchases include 3% GST.
 */
export function goalEstimate(goal: number, currentPure: number, plans: Plan[], rates: RateEntry[], today: string): GoalEstimate {
  const remaining = Math.max(goal - currentPure, 0);
  let monthly = 0;
  const missingRates: Plan[] = [];
  for (const p of plans) {
    if (p.status !== "active") continue;
    const r = latestRate(rates, p.metal, p.purity);
    if (!r) { missingRates.push(p); continue; }
    const effective = p.kind === "digital" ? r.pricePerGram * 1.03 : r.pricePerGram;
    monthly += (p.monthlyAmount / effective) * purityInfo(p.purity).fraction;
  }
  const monthlyPureGrams = monthly > 0 ? monthly : null;
  const months = remaining === 0 ? 0 : monthlyPureGrams ? Math.ceil(remaining / monthlyPureGrams) : null;
  return {
    goal, current: currentPure, remaining, monthlyPureGrams, months,
    reachBy: months === null ? null : addMonths(today.slice(0, 7), months), missingRates,
  };
}

/** Grams you get for a digital purchase: (amount − GST) / rate, with GST at gstPct of the pre-tax price. */
export function digitalPurchase(amount: number, ratePerGram: number, gstPct = 3) {
  const gst = (amount * gstPct) / (100 + gstPct);
  return { gst, grams: (amount - gst) / ratePerGram };
}

export interface GroupMetrics {
  count: number;
  monthly: number;
  totalPaid: number;
  openCost: number;
  pureGrams: number;
  rupees: number;
  /** null if any plan in the group can't be valued. */
  marketValue: number | null;
  saleValue: number | null;
  profitLoss: number | null;
  profitLossPct: number | null;
  /** All-in cost per gram of PURE metal, so 22K and 24K compare fairly. */
  avgCostPerPureGram: number | null;
  gstPaid: number;
  bonusReceived: number;
  xirr: number | null;
  xirrDays: number;
}

export function groupMetrics(ms: PlanMetrics[], today: string): GroupMetrics {
  let value: number | null = 0, sale: number | null = 0, bookedPaid = 0, bookedPure = 0, terminal = 0;
  const flows: CashFlow[] = [];
  for (const m of ms) {
    if (m.marketValue === null) value = null; else if (value !== null) value += m.marketValue;
    if (m.saleValue === null) sale = null; else if (sale !== null) sale += m.saleValue;
    bookedPaid += m.ledger.bookedPaid;
    bookedPure += m.ledger.bookedGrams * purityInfo(m.plan.purity).fraction;
    flows.push(...planCashFlows(m.ledger, 0, today));
    terminal += m.marketValue ?? 0;
  }
  if (value !== null && terminal > 0) flows.push({ date: today, amount: terminal });
  const openCost = ms.reduce((s, m) => s + m.openCost, 0);
  const pl = value === null ? null : value - openCost;
  return {
    count: ms.length,
    monthly: ms.filter((m) => m.plan.status === "active").reduce((s, m) => s + m.plan.monthlyAmount, 0),
    totalPaid: ms.reduce((s, m) => s + m.ledger.totalPaid, 0),
    openCost,
    pureGrams: ms.reduce((s, m) => s + m.pureGrams, 0),
    rupees: ms.reduce((s, m) => s + m.ledger.rupees, 0),
    marketValue: value, saleValue: sale,
    profitLoss: pl, profitLossPct: pl !== null && openCost > 0 ? (pl / openCost) * 100 : null,
    avgCostPerPureGram: bookedPure > EPS ? bookedPaid / bookedPure : null,
    gstPaid: ms.reduce((s, m) => s + m.ledger.gstPaid, 0),
    bonusReceived: ms.reduce((s, m) => s + m.ledger.bonusReceived, 0),
    xirr: value === null ? null : xirr(flows),
    xirrDays: spanDays(flows),
  };
}
