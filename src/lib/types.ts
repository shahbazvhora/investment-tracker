// Core data model. Every record is plain JSON so it can be exported/imported as-is.

export type Metal = "gold" | "silver";

/** Purity codes. Gold uses karats, silver uses fineness (parts per 1000). */
export type GoldPurity = "24K" | "22K" | "18K" | "14K";
export type SilverPurity = "999" | "925" | "900";
export type Purity = GoldPurity | SilverPurity;

export type ThemePref = "system" | "light" | "dark";

/** One person using this device. No login: data never leaves the browser unless exported. */
export interface Profile {
  id: string;
  name: string;
  /** ISO date (yyyy-mm-dd). Optional, used later for age-based goals. */
  dob?: string;
  city?: string;
  /** Default % a jeweller deducts when you sell jewellery back. Editable per holding. */
  defaultSaleDeductionPct: number;
  /** Optional goal in pure grams, per metal. */
  goalPureGrams?: Partial<Record<Metal, number>>;
  createdAt: string;
  /** True for the demo profile, so its data is always labelled SAMPLE. */
  isSample?: boolean;
}

export type RateSource = "manual" | "sample" | (string & {});

/**
 * One price observation for a metal at a purity, in rupees per gram.
 * Rates are shared market data, not per profile.
 * Indian retail rates only: never store a converted international price here.
 */
export interface RateEntry {
  id: string;
  metal: Metal;
  purity: Purity;
  pricePerGram: number;
  /** The day the rate applies to (yyyy-mm-dd, India time). */
  date: string;
  /** When it was saved or fetched (ISO datetime). */
  recordedAt: string;
  source: RateSource;
  note?: string;
}

export type HoldingForm = "jewellery" | "coin" | "bar" | "digital" | "other";

/** Where the metal came from. Links prevent counting SIP grams twice. */
export type HoldingOrigin = "purchase" | "gift" | "jeweller-scheme" | "digital-sip";

export interface CostBreakdown {
  metalValue?: number;
  makingCharges?: number;
  gst?: number;
  other?: number;
}

export interface Holding {
  id: string;
  profileId: string;
  metal: Metal;
  purity: Purity;
  form: HoldingForm;
  name: string;
  weightGrams: number;
  /** yyyy-mm-dd */
  purchaseDate?: string;
  /** What you actually paid, all-in. This is the cost basis. */
  totalPaid: number;
  cost?: CostBreakdown;
  origin: HoldingOrigin;
  /** If origin is a SIP, the plan it came from (Phase 2). */
  planId?: string;
  /** Overrides the profile default for estimated sale value. */
  saleDeductionPct?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

// ---------- SIP / savings plans (Phase 2) ----------

/** jeweller: monthly scheme at a shop. digital: app that buys metal for you (grams, GST, sell rate). */
export type PlanKind = "jeweller" | "digital";

/** How a payment is held. Rupees are NEVER shown as grams until they are booked. */
export type HoldMode = "rupees" | "grams";

export type PlanStatus = "active" | "closed";

export interface Plan {
  id: string;
  profileId: string;
  kind: PlanKind;
  name: string;
  provider?: string;
  metal: Metal;
  purity: Purity;
  monthlyAmount: number;
  /** 1–28: day each instalment is due. */
  dayOfMonth: number;
  /** yyyy-mm-dd: first instalment month. */
  startDate: string;
  /** Jeweller schemes: number of instalments you pay (e.g. 11). */
  tenureMonths?: number;
  /** yyyy-mm-dd */
  maturityDate?: string;
  /** How new payments are held by default (jeweller schemes vary; digital is always grams). */
  defaultMode: HoldMode;
  /** e.g. "Jeweller pays the 12th instalment". */
  bonusNote?: string;
  /** Expected bonus in rupees. Not counted until a bonus entry is recorded. */
  expectedBonus?: number;
  /** Digital apps: the app's current sell (buy-back) price per gram. */
  appSellRate?: { pricePerGram: number; date: string; recordedAt: string };
  status: PlanStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type PlanEntryType = "payment" | "bonus" | "withdrawal";

export interface PlanEntry {
  id: string;
  planId: string;
  profileId: string;
  type: PlanEntryType;
  /** yyyy-mm-dd */
  date: string;
  /**
   * payment: rupees you paid (all-in, incl. GST).
   * bonus: rupee value credited by the jeweller/app.
   * withdrawal: rupees you received in cash (0 when converted into a holding).
   */
  amount: number;
  mode: HoldMode;
  /** grams booked (payment/bonus in grams mode) or taken out (withdrawal). */
  grams?: number;
  /** Rupees taken out of the rupee balance (withdrawal in rupees). */
  rupeesOut?: number;
  /** Buy rate per gram, before GST. */
  rate?: number;
  gst?: number;
  /** withdrawal: the holding this metal was converted into. */
  holdingId?: string;
  note?: string;
}

export interface AppSettings {
  id: "settings";
  activeProfileId?: string;
  theme: ThemePref;
  /** Rates older than this many hours are shown as old. */
  staleAfterHours: number;
  /** Show retail estimates derived from the international price move. */
  showEstimates?: boolean;
  /** International market data sync status. */
  marketLastSuccessAt?: string;
  marketLastAttemptAt?: string;
  marketLastError?: string;
  marketHistoryComplete?: boolean;
}
