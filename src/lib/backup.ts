import { isValidPurity } from "./purity";
import type { HoldMode, Holding, HoldingForm, HoldingOrigin, Metal, Plan, PlanEntry, PlanEntryType, Profile, RateEntry } from "./types";

export const BACKUP_APP = "metal-tracker";
export const BACKUP_VERSION = 2;

export interface BackupFile {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  profiles: Profile[];
  holdings: Holding[];
  rates: RateEntry[];
  plans: Plan[];
  planEntries: PlanEntry[];
}

type BackupData = { profiles: Profile[]; holdings: Holding[]; rates: RateEntry[]; plans?: Plan[]; planEntries?: PlanEntry[] };

export function buildBackup(data: BackupData, now = new Date()): BackupFile {
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), plans: [], planEntries: [], ...data };
}

const METALS: Metal[] = ["gold", "silver"];
const FORMS: HoldingForm[] = ["jewellery", "coin", "bar", "digital", "other"];
const ORIGINS: HoldingOrigin[] = ["purchase", "gift", "jeweller-scheme", "digital-sip"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isStr = (x: unknown): x is string => typeof x === "string";

export function validateHolding(h: unknown): string | null {
  if (!isObj(h)) return "not an object";
  if (!isStr(h.id) || !isStr(h.profileId)) return "missing id/profileId";
  if (!METALS.includes(h.metal as Metal)) return `bad metal "${String(h.metal)}"`;
  if (!isValidPurity(h.metal as Metal, String(h.purity))) return `bad purity "${String(h.purity)}" for ${String(h.metal)}`;
  if (!FORMS.includes(h.form as HoldingForm)) return `bad form "${String(h.form)}"`;
  if (!ORIGINS.includes(h.origin as HoldingOrigin)) return `bad origin "${String(h.origin)}"`;
  if (!isNum(h.weightGrams) || h.weightGrams <= 0) return "weight must be > 0";
  if (!isNum(h.totalPaid) || h.totalPaid < 0) return "total paid must be ≥ 0";
  if (h.purchaseDate !== undefined && !(isStr(h.purchaseDate) && ISO_DATE.test(h.purchaseDate))) return "bad purchase date";
  return null;
}

export function validateRate(r: unknown): string | null {
  if (!isObj(r)) return "not an object";
  if (!isStr(r.id)) return "missing id";
  if (!METALS.includes(r.metal as Metal)) return `bad metal "${String(r.metal)}"`;
  if (!isValidPurity(r.metal as Metal, String(r.purity))) return `bad purity "${String(r.purity)}"`;
  if (!isNum(r.pricePerGram) || r.pricePerGram <= 0) return "price must be > 0";
  if (!isStr(r.date) || !ISO_DATE.test(r.date)) return "bad date";
  if (!isStr(r.recordedAt) || Number.isNaN(Date.parse(r.recordedAt))) return "bad recordedAt";
  if (!isStr(r.source) || !r.source) return "missing source";
  return null;
}

export function validateProfile(p: unknown): string | null {
  if (!isObj(p)) return "not an object";
  if (!isStr(p.id) || !isStr(p.name) || !p.name.trim()) return "missing id/name";
  if (!isNum(p.defaultSaleDeductionPct)) return "missing defaultSaleDeductionPct";
  return null;
}

const MODES: HoldMode[] = ["rupees", "grams"];
const ENTRY_TYPES: PlanEntryType[] = ["payment", "bonus", "withdrawal"];

export function validatePlan(p: unknown): string | null {
  if (!isObj(p)) return "not an object";
  if (!isStr(p.id) || !isStr(p.profileId) || !isStr(p.name) || !p.name.trim()) return "missing id/profileId/name";
  if (p.kind !== "jeweller" && p.kind !== "digital") return `bad kind "${String(p.kind)}"`;
  if (!METALS.includes(p.metal as Metal)) return `bad metal "${String(p.metal)}"`;
  if (!isValidPurity(p.metal as Metal, String(p.purity))) return `bad purity "${String(p.purity)}"`;
  if (!isNum(p.monthlyAmount) || p.monthlyAmount < 0) return "monthly amount must be ≥ 0";
  if (!isNum(p.dayOfMonth) || p.dayOfMonth < 1 || p.dayOfMonth > 31) return "bad day of month";
  if (!isStr(p.startDate) || !ISO_DATE.test(p.startDate)) return "bad start date";
  if (p.tenureMonths !== undefined && (!isNum(p.tenureMonths) || p.tenureMonths < 1)) return "bad tenure";
  if (!MODES.includes(p.defaultMode as HoldMode)) return "bad default mode";
  if (p.status !== "active" && p.status !== "closed") return "bad status";
  return null;
}

export function validateEntry(e: unknown): string | null {
  if (!isObj(e)) return "not an object";
  if (!isStr(e.id) || !isStr(e.planId) || !isStr(e.profileId)) return "missing id/planId/profileId";
  if (!ENTRY_TYPES.includes(e.type as PlanEntryType)) return `bad type "${String(e.type)}"`;
  if (!isStr(e.date) || !ISO_DATE.test(e.date)) return "bad date";
  if (!isNum(e.amount) || e.amount < 0) return "amount must be ≥ 0";
  if (!MODES.includes(e.mode as HoldMode)) return `bad mode "${String(e.mode)}"`;
  for (const k of ["grams", "rupeesOut", "rate", "gst"] as const) {
    if (e[k] !== undefined && (!isNum(e[k]) || (e[k] as number) < 0)) return `${k} must be ≥ 0`;
  }
  if (e.type === "payment" && e.amount <= 0) return "payment amount must be > 0";
  if (e.mode === "grams" && e.type !== "withdrawal" && !(isNum(e.grams) && e.grams > 0)) return "grams required when held as grams";
  if (e.type === "withdrawal" && !((isNum(e.grams) && e.grams > 0) || (isNum(e.rupeesOut) && e.rupeesOut > 0))) return "withdrawal needs grams or rupees taken out";
  return null;
}

/** Throws with a readable message listing the first problems found. */
export function parseBackup(json: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error("This file is not valid JSON.");
  }
  if (!isObj(data) || data.app !== BACKUP_APP) throw new Error("This is not a Metal Tracker backup file.");
  if (!isNum(data.version) || data.version > BACKUP_VERSION) throw new Error("Backup is from a newer version of the app.");
  const errors: string[] = [];
  const check = (list: unknown, name: string, fn: (x: unknown) => string | null) => {
    if (!Array.isArray(list)) { errors.push(`${name}: missing list`); return; }
    list.forEach((x, i) => { const e = fn(x); if (e) errors.push(`${name} #${i + 1}: ${e}`); });
  };
  check(data.profiles, "profiles", validateProfile);
  check(data.holdings, "holdings", validateHolding);
  check(data.rates, "rates", validateRate);
  // Version 1 backups had no plans.
  const plans = data.plans ?? [];
  const planEntries = data.planEntries ?? [];
  check(plans, "plans", validatePlan);
  check(planEntries, "plan entries", validateEntry);
  if (errors.length) throw new Error(`Backup has problems:\n${errors.slice(0, 8).join("\n")}`);
  return { ...(data as unknown as BackupFile), plans: plans as Plan[], planEntries: planEntries as PlanEntry[] };
}

// ---------- CSV ----------

function csvCell(v: unknown): string {
  if (v === undefined || v === null) return "";
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: object[]): string {
  return [headers.join(","), ...rows.map((r) => headers.map((h) => csvCell((r as Record<string, unknown>)[h])).join(","))].join("\n");
}

/** Minimal RFC 4180 parser: quoted fields, escaped quotes, CRLF. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", inQuotes = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ""));
  if (!nonEmpty.length) return [];
  const [head, ...body] = nonEmpty;
  const keys = head.map((h) => h.trim());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

export const HOLDING_CSV_HEADERS = [
  "name", "metal", "purity", "form", "weightGrams", "purchaseDate", "totalPaid",
  "metalValue", "makingCharges", "gst", "other", "origin", "saleDeductionPct", "notes",
];

export function holdingsToCsv(holdings: Holding[]): string {
  return toCsv(HOLDING_CSV_HEADERS, holdings.map((h) => ({ ...h, ...h.cost })));
}

const optNum = (s: string | undefined) => (s === undefined || s === "" ? undefined : Number(s.replace(/,/g, "")));

export function csvToHoldings(text: string, profileId: string, makeId: () => string, now = new Date()): { holdings: Holding[]; errors: string[] } {
  const holdings: Holding[] = [];
  const errors: string[] = [];
  parseCsv(text).forEach((r, i) => {
    const ts = now.toISOString();
    const cost = { metalValue: optNum(r.metalValue), makingCharges: optNum(r.makingCharges), gst: optNum(r.gst), other: optNum(r.other) };
    const h: Holding = {
      id: makeId(), profileId,
      name: r.name || "Unnamed",
      metal: (r.metal || "gold").toLowerCase() as Metal,
      purity: (r.purity || "").toUpperCase() as Holding["purity"],
      form: ((r.form || "jewellery").toLowerCase()) as HoldingForm,
      weightGrams: Number((r.weightGrams || "").replace(/,/g, "")),
      purchaseDate: r.purchaseDate || undefined,
      totalPaid: Number((r.totalPaid || "").replace(/,/g, "")),
      cost: Object.values(cost).some((v) => v !== undefined) ? cost : undefined,
      origin: (r.origin || "purchase") as HoldingOrigin,
      saleDeductionPct: optNum(r.saleDeductionPct),
      notes: r.notes || undefined,
      createdAt: ts, updatedAt: ts,
    };
    const err = validateHolding(h);
    if (err) errors.push(`Row ${i + 2}: ${err}`); else holdings.push(h);
  });
  return { holdings, errors };
}

export const RATE_CSV_HEADERS = ["date", "metal", "purity", "pricePerGram", "source", "recordedAt", "note"];

export function ratesToCsv(rates: RateEntry[]): string {
  return toCsv(RATE_CSV_HEADERS, rates);
}

export function csvToRates(text: string, makeId: () => string, now = new Date()): { rates: RateEntry[]; errors: string[] } {
  const rates: RateEntry[] = [];
  const errors: string[] = [];
  parseCsv(text).forEach((r, i) => {
    const rate: RateEntry = {
      id: makeId(),
      date: r.date,
      metal: (r.metal || "").toLowerCase() as Metal,
      purity: (r.purity || "").toUpperCase() as RateEntry["purity"],
      pricePerGram: Number((r.pricePerGram || "").replace(/,/g, "")),
      // Imported rows keep their stated source; unlabelled rows are treated as manual entries.
      source: r.source || "manual",
      recordedAt: r.recordedAt || now.toISOString(),
      note: r.note || undefined,
    };
    const err = validateRate(rate);
    if (err) errors.push(`Row ${i + 2}: ${err}`); else rates.push(rate);
  });
  return { rates, errors };
}

export const ENTRY_CSV_HEADERS = ["date", "type", "amount", "mode", "grams", "rate", "gst", "rupeesOut", "note"];

export function entriesToCsv(entries: PlanEntry[]): string {
  return toCsv(ENTRY_CSV_HEADERS, entries);
}

/** Instalments for one plan. `mode` defaults to the plan's default mode. */
export function csvToEntries(
  text: string, plan: Pick<Plan, "id" | "profileId" | "defaultMode" | "kind">, makeId: () => string,
): { entries: PlanEntry[]; errors: string[] } {
  const entries: PlanEntry[] = [];
  const errors: string[] = [];
  parseCsv(text).forEach((r, i) => {
    const mode = ((r.mode || (plan.kind === "digital" ? "grams" : plan.defaultMode)).toLowerCase()) as HoldMode;
    const e: PlanEntry = {
      id: makeId(), planId: plan.id, profileId: plan.profileId,
      type: ((r.type || "payment").toLowerCase()) as PlanEntryType,
      date: r.date,
      amount: Number((r.amount || "0").replace(/,/g, "")),
      mode,
      grams: optNum(r.grams), rate: optNum(r.rate), gst: optNum(r.gst), rupeesOut: optNum(r.rupeesOut),
      note: r.note || undefined,
    };
    const err = validateEntry(e);
    if (err) errors.push(`Row ${i + 2}: ${err}`); else entries.push(e);
  });
  return { entries, errors };
}
