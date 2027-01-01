import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { buildBackup, csvToEntries, entriesToCsv, csvToHoldings, csvToRates, holdingsToCsv, parseBackup, parseCsv, ratesToCsv } from "../backup";
import { TrackerDB, deleteProfile, getSettings } from "../db";
import { exportAll, importBackup, loadSample, removeSampleData } from "../repo";
import { summarize } from "../calc";

let n = 0;
const makeId = () => `id-${++n}`;

describe("CSV", () => {
  it("parses quotes, commas and CRLF", () => {
    const rows = parseCsv('name,notes\r\n"Chain, 22K","said ""hi"""\r\nRing,\r\n');
    expect(rows).toEqual([{ name: "Chain, 22K", notes: 'said "hi"' }, { name: "Ring", notes: "" }]);
  });

  it("round-trips holdings", () => {
    const csv = "name,metal,purity,form,weightGrams,purchaseDate,totalPaid,makingCharges\nChain,gold,22k,jewellery,\"10.215\",2025-05-10,\"1,40,000\",12000";
    const { holdings, errors } = csvToHoldings(csv, "p1", makeId);
    expect(errors).toEqual([]);
    expect(holdings[0]).toMatchObject({ purity: "22K", weightGrams: 10.215, totalPaid: 140000, cost: { makingCharges: 12000 } });
    const again = csvToHoldings(holdingsToCsv(holdings), "p1", makeId);
    expect(again.holdings[0]).toMatchObject({ name: "Chain", purity: "22K", weightGrams: 10.215, totalPaid: 140000 });
  });

  it("rejects rows with a purity from the wrong metal", () => {
    const { holdings, errors } = csvToHoldings("name,metal,purity,weightGrams,totalPaid\nBar,silver,22K,10,100", "p1", makeId);
    expect(holdings).toHaveLength(0);
    expect(errors[0]).toMatch(/Row 2: bad purity/);
  });

  it("round-trips rates and keeps their source", () => {
    const { rates, errors } = csvToRates("date,metal,purity,pricePerGram,source\n2027-01-01,gold,22K,11535,sample", makeId);
    expect(errors).toEqual([]);
    expect(rates[0].source).toBe("sample");
    const again = csvToRates(ratesToCsv(rates), makeId);
    expect(again.rates[0]).toMatchObject({ pricePerGram: 11535, source: "sample", date: "2027-01-01" });
  });
});

describe("JSON backup", () => {
  it("rejects files that are not backups", () => {
    expect(() => parseBackup("nope")).toThrow(/not valid JSON/);
    expect(() => parseBackup("{}")).toThrow(/not a Metal Tracker backup/);
  });

  it("export → import restores the same data", async () => {
    const src = new TrackerDB(`t-${Math.random()}`);
    await loadSample(src);
    const json = JSON.stringify(await exportAll(src));

    const dst = new TrackerDB(`t-${Math.random()}`);
    await importBackup(dst, parseBackup(json), "replace");
    expect(await dst.holdings.count()).toBe(1);
    expect(await dst.rates.count()).toBe(2);
    expect(await dst.plans.count()).toBe(2);
    expect(await dst.planEntries.count()).toBe(7);
    const s = await getSettings(dst);
    expect(s.activeProfileId).toBe((await dst.profiles.toArray())[0].id);

    const p = (await dst.profiles.toArray())[0];
    const sum = summarize(await dst.holdings.toArray(), await dst.rates.toArray(), p.defaultSaleDeductionPct);
    expect(Math.round(sum.total.marketValue)).toBe(117830);
  });

  it("merge keeps existing records", async () => {
    const db = new TrackerDB(`t-${Math.random()}`);
    await loadSample(db);
    const other = buildBackup({ profiles: [{ id: "x", name: "Asha", defaultSaleDeductionPct: 3, createdAt: "2027-01-01T00:00:00Z" }], holdings: [], rates: [] });
    await importBackup(db, parseBackup(JSON.stringify(other)), "merge");
    expect(await db.profiles.count()).toBe(2);
  });
});

describe("sample data", () => {
  it("is labelled, and removing it removes sample rates too", async () => {
    const db = new TrackerDB(`t-${Math.random()}`);
    await loadSample(db);
    const rates = await db.rates.toArray();
    expect(rates.every((r) => r.source === "sample")).toBe(true);
    expect(rates.some((r) => r.metal === "silver")).toBe(false);
    await db.rates.add({ id: "m", metal: "gold", purity: "22K", pricePerGram: 11600, date: "2027-01-02", recordedAt: "2027-01-02T05:00:00Z", source: "manual" });
    await removeSampleData(db);
    expect(await db.profiles.count()).toBe(0);
    expect((await db.rates.toArray()).map((r) => r.id)).toEqual(["m"]);
  });

  it("deleting a profile deletes its holdings only", async () => {
    const db = new TrackerDB(`t-${Math.random()}`);
    const id = await loadSample(db);
    await deleteProfile(db, id);
    expect(await db.holdings.count()).toBe(0);
    expect(await db.rates.count()).toBe(2);
  });
});

describe("plans in backups", () => {
  it("accepts version 1 backups without plans", () => {
    const v1 = JSON.stringify({ app: "metal-tracker", version: 1, exportedAt: "", profiles: [], holdings: [], rates: [] });
    const b = parseBackup(v1);
    expect(b.plans).toEqual([]);
    expect(b.planEntries).toEqual([]);
  });

  it("rejects a grams payment without grams", () => {
    const bad = buildBackup({ profiles: [], holdings: [], rates: [], plans: [], planEntries: [
      { id: "e", planId: "p", profileId: "x", type: "payment", date: "2027-01-01", amount: 100, mode: "grams" },
    ] });
    expect(() => parseBackup(JSON.stringify(bad))).toThrow(/grams required/);
  });

  it("round-trips instalments through CSV", () => {
    const plan = { id: "p", profileId: "x", defaultMode: "rupees" as const, kind: "jeweller" as const };
    const { entries, errors } = csvToEntries("date,amount\n2026-07-05,\"10,000\"\n2026-08-05,10000\nbad,1", plan, makeId);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ type: "payment", mode: "rupees", amount: 10000 });
    expect(errors[0]).toMatch(/Row 4: bad date/);
    const again = csvToEntries(entriesToCsv(entries), plan, makeId);
    expect(again.entries).toHaveLength(2);
  });

  it("digital plan CSV rows default to grams and need grams", () => {
    const plan = { id: "p", profileId: "x", defaultMode: "grams" as const, kind: "digital" as const };
    const { entries, errors } = csvToEntries("date,amount,grams,rate,gst\n2027-01-01,10000,0.7715,12584,291.26\n2027-02-01,10000,,,", plan, makeId);
    expect(entries[0]).toMatchObject({ mode: "grams", grams: 0.7715, rate: 12584 });
    expect(errors[0]).toMatch(/grams required/);
  });
});
