import Dexie, { type Table } from "dexie";
import type { MarketDay, MarketStore } from "./market";
import type { AppSettings, Holding, Plan, PlanEntry, Profile, RateEntry } from "./types";

export class TrackerDB extends Dexie {
  profiles!: Table<Profile, string>;
  holdings!: Table<Holding, string>;
  rates!: Table<RateEntry, string>;
  settings!: Table<AppSettings, string>;
  plans!: Table<Plan, string>;
  planEntries!: Table<PlanEntry, string>;
  /** International market data, one row per weekday. Re-fetchable, so not in backups. */
  market!: Table<MarketDay, string>;

  constructor(name = "metal-tracker") {
    super(name);
    this.version(1).stores({
      profiles: "id, name",
      holdings: "id, profileId, metal, purchaseDate",
      rates: "id, [metal+purity], date, recordedAt",
      settings: "id",
    });
    this.version(2).stores({
      plans: "id, profileId",
      planEntries: "id, planId, profileId, date",
    });
    this.version(3).stores({ market: "date" });
  }
}

let _db: TrackerDB | null = null;

/** Browser-only singleton. */
export function getDB(): TrackerDB {
  if (!_db) _db = new TrackerDB();
  return _db;
}

export const DEFAULT_SETTINGS: AppSettings = { id: "settings", theme: "system", staleAfterHours: 24, showEstimates: true };

export function marketStore(db: TrackerDB): MarketStore {
  return {
    latestDate: async () => (await db.market.orderBy("date").last())?.date ?? null,
    earliestDate: async () => (await db.market.orderBy("date").first())?.date ?? null,
    put: async (days) => { await db.market.bulkPut(days); },
  };
}

export async function getSettings(db: TrackerDB): Promise<AppSettings> {
  return (await db.settings.get("settings")) ?? DEFAULT_SETTINGS;
}

export async function updateSettings(db: TrackerDB, patch: Partial<Omit<AppSettings, "id">>) {
  const cur = await getSettings(db);
  await db.settings.put({ ...cur, ...patch, id: "settings" });
}

export function newId(): string {
  return crypto.randomUUID();
}

/** Deletes a profile and all of its holdings and plans. Shared rates are kept. */
export async function deleteProfile(db: TrackerDB, profileId: string) {
  await db.transaction("rw", [db.profiles, db.holdings, db.plans, db.planEntries, db.settings], async () => {
    await db.holdings.where("profileId").equals(profileId).delete();
    await db.plans.where("profileId").equals(profileId).delete();
    await db.planEntries.where("profileId").equals(profileId).delete();
    await db.profiles.delete(profileId);
    const s = await getSettings(db);
    if (s.activeProfileId === profileId) {
      const next = await db.profiles.toCollection().first();
      await db.settings.put({ ...s, activeProfileId: next?.id });
    }
  });
}

/** Deletes a plan and its entries. Holdings converted from it are kept (they are real metal you own). */
export async function deletePlan(db: TrackerDB, planId: string) {
  await db.transaction("rw", [db.plans, db.planEntries, db.holdings], async () => {
    await db.planEntries.where("planId").equals(planId).delete();
    await db.plans.delete(planId);
    const linked = (await db.holdings.toArray()).filter((h) => h.planId === planId);
    for (const h of linked) await db.holdings.put({ ...h, planId: undefined });
  });
}
