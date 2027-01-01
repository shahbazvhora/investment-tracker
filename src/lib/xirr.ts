// XIRR: annualised return for dated cash flows (money paid in is negative, value now is positive).

export interface CashFlow {
  /** yyyy-mm-dd or ISO datetime */
  date: string;
  amount: number;
}

const DAY = 86400_000;

function years(from: number, to: number) {
  return (to - from) / DAY / 365;
}

function npv(rate: number, flows: { t: number; amount: number }[]) {
  return flows.reduce((sum, f) => sum + f.amount / Math.pow(1 + rate, f.t), 0);
}

/**
 * Returns the annual rate as a fraction (0.12 = 12%), or null when it cannot be computed
 * (need at least one negative and one positive flow).
 */
export function xirr(cashflows: CashFlow[]): number | null {
  if (cashflows.length < 2) return null;
  const hasNeg = cashflows.some((c) => c.amount < 0);
  const hasPos = cashflows.some((c) => c.amount > 0);
  if (!hasNeg || !hasPos) return null;

  const times = cashflows.map((c) => new Date(c.date).getTime());
  const t0 = Math.min(...times);
  const flows = cashflows.map((c, i) => ({ t: years(t0, times[i]), amount: c.amount }));
  if (flows.every((f) => f.t === 0)) return null;

  // Bisection on a bracket is slow but never diverges; range -99.99% to +1,000,000%.
  let lo = -0.9999, hi = 10000;
  let fLo = npv(lo, flows);
  const fHi = npv(hi, flows);
  if (Number.isNaN(fLo) || Number.isNaN(fHi) || fLo * fHi > 0) return null;
  for (let i = 0; i < 300; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid, flows);
    if (Math.abs(fMid) < 1e-7 || hi - lo < 1e-10) return mid;
    if (fLo * fMid < 0) { hi = mid; } else { lo = mid; fLo = fMid; }
  }
  return (lo + hi) / 2;
}

/** Days between the first and last cash flow. Annualised returns over short spans swing wildly. */
export function spanDays(cashflows: CashFlow[]): number {
  if (cashflows.length < 2) return 0;
  const t = cashflows.map((c) => new Date(c.date).getTime());
  return Math.round((Math.max(...t) - Math.min(...t)) / DAY);
}
