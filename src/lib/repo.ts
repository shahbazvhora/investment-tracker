import { buildBackup, type BackupFile } from "./backup";
import { getSettings, newId, type TrackerDB } from "./db";
import { costOfWithdrawal, digitalPurchase } from "./sip";
import type { Holding, HoldingForm, Plan, PlanEntry, Profile, Purity, RateEntry } from "./types";

export async function exportAll(db: TrackerDB): Promise<BackupFile> {
  const [profiles, holdings, rates, plans, planEntries] = await Promise.all([
    db.profiles.toArray(), db.holdings.toArray(), db.rates.toArray(), db.plans.toArray(), db.planEntries.toArray(),
  ]);
  return buildBackup({ profiles, holdings, rates, plans, planEntries });
}

const ALL = (db: TrackerDB) => [db.profiles, db.holdings, db.rates, db.plans, db.planEntries, db.settings];

/**
 * merge: add or overwrite records by id, keep everything else.
 * replace: wipe profiles, holdings, rates and plans first.
 */
export async function importBackup(db: TrackerDB, backup: BackupFile, mode: "merge" | "replace") {
  await db.transaction("rw", ALL(db), async () => {
    if (mode === "replace") {
      await Promise.all([db.profiles.clear(), db.holdings.clear(), db.rates.clear(), db.plans.clear(), db.planEntries.clear()]);
    }
    await db.profiles.bulkPut(backup.profiles);
    await db.holdings.bulkPut(backup.holdings);
    await db.rates.bulkPut(backup.rates);
    await db.plans.bulkPut(backup.plans);
    await db.planEntries.bulkPut(backup.planEntries);
    const s = await getSettings(db);
    const active = s.activeProfileId && (await db.profiles.get(s.activeProfileId));
    if (!active) await db.settings.put({ ...s, activeProfileId: backup.profiles[0]?.id });
  });
}

export const SAMPLE_NOTE = "Sample data. Starting rate from the project brief (1 Jan 2027). Replace with today's rate.";

/**
 * Demo profile: 10.215 g of 22K bought for ₹1,40,000, the 1 Jan 2027 starting rates,
 * and ₹20,000/month split across a jeweller scheme (held as rupees) and a digital gold plan.
 * Everything is marked sample. No past prices are invented: the jeweller instalments are held
 * as rupees, and the single digital purchase uses the sample 24K rate of 1 Jan 2027.
 */
export async function loadSample(db: TrackerDB, now = new Date()): Promise<string> {
  const ts = now.toISOString();
  const profile: Profile = {
    id: newId(), name: "Demo (sample)", defaultSaleDeductionPct: 5, createdAt: ts, isSample: true,
    goalPureGrams: { gold: 50 },
  };
  const holding: Holding = {
    id: newId(), profileId: profile.id, metal: "gold", purity: "22K", form: "jewellery",
    name: "22K jewellery (sample)", weightGrams: 10.215, totalPaid: 140000, origin: "purchase",
    notes: "Sample holding from the brief. Purchase date and cost split not known.",
    createdAt: ts, updatedAt: ts,
  };
  const rates: RateEntry[] = [
    { id: newId(), metal: "gold", purity: "22K", pricePerGram: 11535, date: "2027-01-01", recordedAt: ts, source: "sample", note: SAMPLE_NOTE },
    { id: newId(), metal: "gold", purity: "24K", pricePerGram: 12584, date: "2027-01-01", recordedAt: ts, source: "sample", note: SAMPLE_NOTE },
  ];
  const jeweller: Plan = {
    id: newId(), profileId: profile.id, kind: "jeweller", name: "Jeweller scheme (sample)", metal: "gold", purity: "22K",
    monthlyAmount: 10000, dayOfMonth: 5, startDate: "2026-07-05", tenureMonths: 11, defaultMode: "rupees",
    bonusNote: "Jeweller adds one instalment at maturity (sample)", expectedBonus: 10000, status: "active",
    createdAt: ts, updatedAt: ts,
  };
  const digital: Plan = {
    id: newId(), profileId: profile.id, kind: "digital", name: "Digital gold (sample)", metal: "gold", purity: "24K",
    monthlyAmount: 10000, dayOfMonth: 1, startDate: "2027-01-01", defaultMode: "grams", status: "active",
    createdAt: ts, updatedAt: ts,
  };
  const entries: PlanEntry[] = ["07", "08", "09", "10", "11", "12"].map((m) => ({
    id: newId(), planId: jeweller.id, profileId: profile.id, type: "payment", date: `2026-${m}-05`,
    amount: 10000, mode: "rupees", note: "sample",
  }));
  const d = digitalPurchase(10000, 12584);
  entries.push({
    id: newId(), planId: digital.id, profileId: profile.id, type: "payment", date: "2027-01-01", amount: 10000,
    mode: "grams", rate: 12584, gst: round(d.gst, 2), grams: round(d.grams, 4), note: "sample",
  });

  await db.transaction("rw", ALL(db), async () => {
    await db.profiles.add(profile);
    await db.holdings.add(holding);
    await db.rates.bulkAdd(rates);
    await db.plans.bulkAdd([jeweller, digital]);
    await db.planEntries.bulkAdd(entries);
    const s = await getSettings(db);
    await db.settings.put({ ...s, activeProfileId: profile.id });
  });
  return profile.id;
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/** Remove every sample profile with its holdings and plans, and all sample rates. */
export async function removeSampleData(db: TrackerDB) {
  await db.transaction("rw", ALL(db), async () => {
    const samples = (await db.profiles.toArray()).filter((p) => p.isSample);
    for (const p of samples) {
      await db.holdings.where("profileId").equals(p.id).delete();
      await db.plans.where("profileId").equals(p.id).delete();
      await db.planEntries.where("profileId").equals(p.id).delete();
      await db.profiles.delete(p.id);
    }
    const sampleRates = (await db.rates.toArray()).filter((r) => r.source === "sample").map((r) => r.id);
    await db.rates.bulkDelete(sampleRates);
    const s = await getSettings(db);
    if (!s.activeProfileId || samples.some((p) => p.id === s.activeProfileId)) {
      const next = await db.profiles.toCollection().first();
      await db.settings.put({ ...s, activeProfileId: next?.id });
    }
  });
}

export interface ConvertInput {
  date: string;
  /** Grams taken out of the plan's metal balance. */
  gramsOut: number;
  /** Rupees taken out of the plan's rupee balance. */
  rupeesOut: number;
  holdingName: string;
  form: HoldingForm;
  purity: Purity;
  /** Weight of the item you received (jewellery weight can differ from grams out). */
  weightGrams: number;
  /** Extra you paid at the counter (making charges, top-up, GST). */
  extraPaid: number;
  closePlan: boolean;
}

/**
 * Moves metal/rupees out of a plan into a new holding, in one transaction.
 * The holding's cost = the plan's cost basis of what was taken out + anything extra you paid,
 * so the total you paid is not counted twice.
 */
export async function convertToHolding(db: TrackerDB, plan: Plan, input: ConvertInput): Promise<string> {
  const ts = new Date().toISOString();
  const holdingId = newId();
  await db.transaction("rw", [db.plans, db.planEntries, db.holdings], async () => {
    const entries = await db.planEntries.where("planId").equals(plan.id).toArray();
    const cost = costOfWithdrawal(entries, input.gramsOut, input.rupeesOut);
    await db.holdings.add({
      id: holdingId, profileId: plan.profileId, metal: plan.metal, purity: input.purity, form: input.form,
      name: input.holdingName, weightGrams: input.weightGrams, purchaseDate: input.date,
      totalPaid: round(cost + input.extraPaid, 2),
      cost: input.extraPaid > 0 ? { other: input.extraPaid } : undefined,
      origin: plan.kind === "jeweller" ? "jeweller-scheme" : "digital-sip", planId: plan.id,
      notes: `From ${plan.name}. Cost = ₹${round(cost, 2)} from the plan${input.extraPaid ? ` + ₹${input.extraPaid} paid extra` : ""}.`,
      createdAt: ts, updatedAt: ts,
    });
    await db.planEntries.add({
      id: newId(), planId: plan.id, profileId: plan.profileId, type: "withdrawal", date: input.date, amount: 0,
      mode: input.gramsOut > 0 ? "grams" : "rupees",
      grams: input.gramsOut || undefined, rupeesOut: input.rupeesOut || undefined, holdingId,
      note: `Converted into "${input.holdingName}"`,
    });
    if (input.closePlan) await db.plans.put({ ...plan, status: "closed", updatedAt: ts });
  });
  return holdingId;
}
