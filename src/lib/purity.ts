import type { Metal, Purity } from "./types";

export interface PurityInfo {
  code: Purity;
  metal: Metal;
  label: string;
  /** Fraction of pure metal. Gold: karat / 24. Silver: fineness / 1000. */
  fraction: number;
}

export const PURITIES: PurityInfo[] = [
  { code: "24K", metal: "gold", label: "24K (999)", fraction: 24 / 24 },
  { code: "22K", metal: "gold", label: "22K (916)", fraction: 22 / 24 },
  { code: "18K", metal: "gold", label: "18K (750)", fraction: 18 / 24 },
  { code: "14K", metal: "gold", label: "14K (585)", fraction: 14 / 24 },
  { code: "999", metal: "silver", label: "999 fine", fraction: 999 / 1000 },
  { code: "925", metal: "silver", label: "925 sterling", fraction: 925 / 1000 },
  { code: "900", metal: "silver", label: "900 coin", fraction: 900 / 1000 },
];

const BY_CODE = new Map(PURITIES.map((p) => [p.code, p]));

export function purityInfo(code: Purity): PurityInfo {
  const p = BY_CODE.get(code);
  if (!p) throw new Error(`Unknown purity: ${code}`);
  return p;
}

export function puritiesFor(metal: Metal): PurityInfo[] {
  return PURITIES.filter((p) => p.metal === metal);
}

export function isValidPurity(metal: Metal, code: string): code is Purity {
  const p = BY_CODE.get(code as Purity);
  return !!p && p.metal === metal;
}

/** The purities shown as headline rates on Home. */
export const HEADLINE_RATES: { metal: Metal; purity: Purity }[] = [
  { metal: "gold", purity: "22K" },
  { metal: "gold", purity: "24K" },
  { metal: "silver", purity: "999" },
];

export const METAL_LABEL: Record<Metal, string> = { gold: "Gold", silver: "Silver" };
