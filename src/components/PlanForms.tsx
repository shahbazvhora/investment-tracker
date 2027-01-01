"use client";

import { useState } from "react";
import { formatGrams, formatINR } from "@/lib/format";
import { puritiesFor } from "@/lib/purity";
import { costOfWithdrawal, digitalPurchase, maturityDate, type PlanLedger } from "@/lib/sip";
import type { HoldMode, HoldingForm, Metal, Plan, PlanEntry, PlanEntryType, PlanKind, Purity } from "@/lib/types";
import type { ConvertInput } from "@/lib/repo";
import { Button, Field, Input, Segmented, Select, parseAmount } from "./ui";

const num = (s: string) => parseAmount(s);
const bad = (n: number | undefined, allowZero = false) => n === undefined || Number.isNaN(n) || (allowZero ? n < 0 : n <= 0);
const str = (n?: number) => (n === undefined ? "" : String(n));
const r2 = (n: number) => String(Math.round(n * 100) / 100);
const r4 = (n: number) => String(Math.round(n * 10000) / 10000);

// ---------- Plan ----------

export type PlanDraft = Omit<Plan, "id" | "profileId" | "createdAt" | "updatedAt">;

export function PlanForm({ initial, today, onSubmit, onCancel }: {
  initial?: Plan; today: string; onSubmit: (d: PlanDraft) => void | Promise<void>; onCancel: () => void;
}) {
  const [kind, setKind] = useState<PlanKind>(initial?.kind ?? "jeweller");
  const [name, setName] = useState(initial?.name ?? "");
  const [provider, setProvider] = useState(initial?.provider ?? "");
  const [metal, setMetal] = useState<Metal>(initial?.metal ?? "gold");
  const [purity, setPurity] = useState<Purity>(initial?.purity ?? "22K");
  const [monthly, setMonthly] = useState(str(initial?.monthlyAmount));
  const [day, setDay] = useState(str(initial?.dayOfMonth ?? 5));
  const [start, setStart] = useState(initial?.startDate ?? today);
  const [tenure, setTenure] = useState(str(initial?.tenureMonths ?? 11));
  const [maturity, setMaturity] = useState(initial?.maturityDate ?? "");
  const [mode, setMode] = useState<HoldMode>(initial?.defaultMode ?? "rupees");
  const [bonusNote, setBonusNote] = useState(initial?.bonusNote ?? "");
  const [bonus, setBonus] = useState(str(initial?.expectedBonus));
  const [status, setStatus] = useState(initial?.status ?? "active");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [err, setErr] = useState<string | null>(null);

  function changeKind(k: PlanKind) {
    setKind(k);
    if (!initial) { setPurity(metal === "gold" ? (k === "digital" ? "24K" : "22K") : "999"); setDay(k === "digital" ? "1" : "5"); }
  }
  function changeMetal(m: Metal) {
    setMetal(m);
    setPurity(m === "gold" ? (kind === "digital" ? "24K" : "22K") : "999");
  }

  const t = num(tenure);
  const autoMaturity = kind === "jeweller" && t && !Number.isNaN(t) && start
    ? maturityDate({ startDate: start, tenureMonths: t, dayOfMonth: Number(day) || 1 } as Plan) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const m = num(monthly), d = num(day), b = num(bonus);
    if (!name.trim()) return setErr("Give the plan a name.");
    if (bad(m)) return setErr("Enter the monthly amount.");
    if (bad(d) || d! > 28) return setErr("Day of month should be 1–28.");
    if (!start) return setErr("Enter the start date.");
    if (kind === "jeweller" && (bad(t) || t! > 60)) return setErr("Enter the number of instalments (e.g. 11).");
    if (b !== undefined && Number.isNaN(b)) return setErr("Expected bonus must be an amount.");
    setErr(null);
    await onSubmit({
      kind, name: name.trim(), provider: provider.trim() || undefined, metal, purity,
      monthlyAmount: m!, dayOfMonth: Math.round(d!), startDate: start,
      tenureMonths: kind === "jeweller" ? Math.round(t!) : undefined,
      maturityDate: kind === "jeweller" && maturity ? maturity : undefined,
      defaultMode: kind === "digital" ? "grams" : mode,
      bonusNote: kind === "jeweller" ? bonusNote.trim() || undefined : undefined,
      expectedBonus: kind === "jeweller" ? b : undefined,
      appSellRate: initial?.appSellRate,
      status, notes: notes.trim() || undefined,
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Segmented value={kind} onChange={changeKind} options={[{ value: "jeweller", label: "Jeweller scheme" }, { value: "digital", label: "Digital app" }]} />
      <p className="text-xs text-muted">
        {kind === "jeweller"
          ? "A monthly scheme at a jewellery shop. Payments are held as rupees or booked as grams, and usually redeemed as jewellery at maturity."
          : "An app that buys metal for you each month. You own grams straight away; GST is charged and the app quotes its own sell price."}
      </p>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Plan name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "jeweller" ? "e.g. Gold savings scheme" : "e.g. Digital gold"} /></Field>
        <Field label={kind === "jeweller" ? "Jeweller" : "App"} hint="Optional"><Input value={provider} onChange={(e) => setProvider(e.target.value)} /></Field>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={metal} onChange={changeMetal} options={[{ value: "gold", label: "Gold" }, { value: "silver", label: "Silver" }]} />
        <Select value={purity} onChange={(e) => setPurity(e.target.value as Purity)} className="w-auto flex-1" aria-label="Purity">
          {puritiesFor(metal).map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}
        </Select>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Field label="Monthly ₹"><Input inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} placeholder="10,000" /></Field>
        <Field label="Due day"><Input inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value)} /></Field>
        <Field label="Start date"><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
      </div>

      {kind === "jeweller" && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Instalments" hint="You pay this many months"><Input inputMode="numeric" value={tenure} onChange={(e) => setTenure(e.target.value)} /></Field>
            <Field label="Maturity date" hint={autoMaturity ? `Blank = ${autoMaturity}` : "Optional"}><Input type="date" value={maturity} onChange={(e) => setMaturity(e.target.value)} /></Field>
          </div>
          <Field label="How does the jeweller hold each payment?" hint={mode === "rupees" ? "Rupees: the money is kept as a balance and turned into gold at maturity, at that day's rate." : "Grams: each payment buys gold at that day's rate, so you need the rate or grams from your receipt."}>
            <Segmented value={mode} onChange={setMode} options={[{ value: "rupees", label: "As rupees" }, { value: "grams", label: "Booked as grams" }]} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Bonus rule" hint="Optional"><Input value={bonusNote} onChange={(e) => setBonusNote(e.target.value)} placeholder="e.g. 1 instalment free" /></Field>
            <Field label="Expected bonus ₹" hint="Counted only once received"><Input inputMode="decimal" value={bonus} onChange={(e) => setBonus(e.target.value)} /></Field>
          </div>
        </>
      )}

      {initial && (
        <Field label="Status">
          <Segmented value={status} onChange={setStatus} options={[{ value: "active", label: "Active" }, { value: "closed", label: "Closed" }]} />
        </Field>
      )}
      <Field label="Notes"><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Passbook / account no." /></Field>

      {err && <p className="text-sm text-neg">{err}</p>}
      <div className="flex gap-2">
        <Button type="submit" className="flex-1">{initial ? "Save plan" : "Add plan"}</Button>
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

// ---------- Entries ----------

export type EntryDraft = Omit<PlanEntry, "id" | "planId" | "profileId">;

export function EntryForm({ plan, ledger, initial, initialType = "payment", today, onSubmit, onCancel }: {
  plan: Plan; ledger: PlanLedger; initial?: PlanEntry; initialType?: PlanEntryType; today: string;
  onSubmit: (d: EntryDraft) => void | Promise<void>; onCancel: () => void;
}) {
  const digital = plan.kind === "digital";
  const [type, setType] = useState<PlanEntryType>(initial?.type ?? initialType);
  const [date, setDate] = useState(initial?.date ?? today);
  const [amount, setAmount] = useState(str(initial?.amount ?? (initialType === "payment" ? plan.monthlyAmount : undefined)));
  const [mode, setMode] = useState<HoldMode>(initial?.mode ?? (digital ? "grams" : plan.defaultMode));
  const [grams, setGrams] = useState(str(initial?.grams));
  const [rate, setRate] = useState(str(initial?.rate));
  const [gst, setGst] = useState(str(initial?.gst));
  const [rupeesOut, setRupeesOut] = useState(str(initial?.rupeesOut));
  const [note, setNote] = useState(initial?.note ?? "");
  const [err, setErr] = useState<string | null>(null);

  const a = num(amount), rt = num(rate);
  const canCalc = !bad(a) && !bad(rt);
  function calc() {
    if (!canCalc) return;
    if (digital) {
      const d = digitalPurchase(a!, rt!);
      setGst(r2(d.gst)); setGrams(r4(d.grams));
    } else {
      setGrams(r4(a! / rt!));
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const g = num(grams), gs = num(gst), ro = num(rupeesOut);
    if (!date) return setErr("Enter the date.");
    if (type === "payment" && bad(a)) return setErr("Enter the amount you paid.");
    if (type === "bonus" && bad(a)) return setErr("Enter the bonus value in rupees.");
    if (type === "withdrawal" && bad(a, true)) return setErr("Enter the cash you received (0 if none).");
    if (type !== "withdrawal" && mode === "grams" && bad(g)) return setErr("Enter the grams (from your receipt), or use Calculate.");
    if ([rt, gs].some((x) => x !== undefined && Number.isNaN(x))) return setErr("Rate and GST must be numbers.");
    if (type === "withdrawal") {
      if (bad(g, true) && bad(ro, true)) return setErr("Enter grams or rupees taken out.");
      if ((g ?? 0) <= 0 && (ro ?? 0) <= 0) return setErr("Enter grams or rupees taken out.");
      if ((g ?? 0) > ledger.grams + 1e-9) return setErr(`Only ${formatGrams(ledger.grams, 4)} is in this plan.`);
      if ((ro ?? 0) > ledger.rupees + 1e-9) return setErr(`Only ${formatINR(ledger.rupees)} is held as rupees.`);
    }
    setErr(null);
    await onSubmit({
      type, date, amount: a ?? 0,
      mode: type === "withdrawal" ? ((g ?? 0) > 0 ? "grams" : "rupees") : mode,
      grams: (type === "withdrawal" || mode === "grams") && g ? g : undefined,
      rate: type === "payment" && mode === "grams" ? rt : undefined,
      gst: type === "payment" ? gs : undefined,
      rupeesOut: type === "withdrawal" && ro ? ro : undefined,
      holdingId: initial?.holdingId,
      note: note.trim() || undefined,
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {!initial && (
        <Segmented value={type} onChange={(t) => { setType(t); if (t !== "payment") setAmount(""); }}
          options={[{ value: "payment", label: "Payment" }, { value: "bonus", label: "Bonus" }, { value: "withdrawal", label: "Sell / withdraw" }]} />
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date"><Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label={type === "payment" ? "Amount paid ₹" : type === "bonus" ? "Bonus value ₹" : "Cash received ₹"} hint={type === "payment" && digital ? "All-in, including GST" : undefined}>
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
      </div>

      {type !== "withdrawal" && !digital && (
        <Field label="Held as">
          <Segmented value={mode} onChange={setMode} options={[{ value: "rupees", label: "Rupees" }, { value: "grams", label: "Grams" }]} />
        </Field>
      )}

      {type === "payment" && mode === "grams" && (
        <div className="space-y-3 rounded-xl border border-line p-3">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Rate ₹/g" hint="Before GST"><Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
            <Field label="GST ₹"><Input inputMode="decimal" value={gst} onChange={(e) => setGst(e.target.value)} /></Field>
            <Field label="Grams"><Input inputMode="decimal" value={grams} onChange={(e) => setGrams(e.target.value)} /></Field>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" className="min-h-8 px-3 text-xs" disabled={!canCalc} onClick={calc}>
              Calculate {digital ? "GST (3%) and grams" : "grams"}
            </Button>
            <span className="text-xs text-muted">Prefer the grams on your receipt if they differ.</span>
          </div>
        </div>
      )}

      {type === "bonus" && mode === "grams" && (
        <Field label="Grams credited"><Input inputMode="decimal" value={grams} onChange={(e) => setGrams(e.target.value)} /></Field>
      )}

      {type === "withdrawal" && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Grams taken out" hint={`In plan: ${formatGrams(ledger.grams, 4)}`}><Input inputMode="decimal" value={grams} onChange={(e) => setGrams(e.target.value)} /></Field>
          <Field label="Rupees taken out" hint={`Held: ${formatINR(ledger.rupees)}`}><Input inputMode="decimal" value={rupeesOut} onChange={(e) => setRupeesOut(e.target.value)} /></Field>
        </div>
      )}

      <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Receipt no." /></Field>
      {err && <p className="text-sm text-neg">{err}</p>}
      <div className="flex gap-2">
        <Button type="submit" className="flex-1">{initial ? "Save" : "Add"}</Button>
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

// ---------- Convert to holding ----------

export function ConvertForm({ plan, entries, ledger, today, onSubmit, onCancel }: {
  plan: Plan; entries: PlanEntry[]; ledger: PlanLedger; today: string;
  onSubmit: (d: ConvertInput) => void | Promise<void>; onCancel: () => void;
}) {
  const jeweller = plan.kind === "jeweller";
  const [date, setDate] = useState(today);
  const [gramsOut, setGramsOut] = useState(ledger.grams ? r4(ledger.grams) : "");
  const [rupeesOut, setRupeesOut] = useState(ledger.rupees ? r2(ledger.rupees) : "");
  const [name, setName] = useState(jeweller ? "" : `${plan.metal === "gold" ? "Gold" : "Silver"} coin`);
  const [form, setForm] = useState<HoldingForm>(jeweller ? "jewellery" : "coin");
  const [purity, setPurity] = useState<Purity>(plan.purity);
  const [weight, setWeight] = useState(jeweller ? "" : ledger.grams ? r4(ledger.grams) : "");
  const [extra, setExtra] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const g = num(gramsOut) ?? 0, r = num(rupeesOut) ?? 0;
  const takesAll = Math.abs(g - ledger.grams) < 1e-4 && Math.abs(r - ledger.rupees) < 0.01;
  const [close, setClose] = useState(true);
  const cost = Number.isNaN(g) || Number.isNaN(r) ? 0 : costOfWithdrawal(entries, g, r);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const w = num(weight), x = num(extra) ?? 0;
    if (Number.isNaN(g) || Number.isNaN(r) || g < 0 || r < 0 || (g === 0 && r === 0)) return setErr("Enter grams and/or rupees taken out of the plan.");
    if (g > ledger.grams + 1e-9) return setErr(`Only ${formatGrams(ledger.grams, 4)} is in the plan.`);
    if (r > ledger.rupees + 0.001) return setErr(`Only ${formatINR(ledger.rupees)} is held as rupees.`);
    if (!name.trim()) return setErr("Name the item, e.g. \"Bangle\".");
    if (bad(w)) return setErr("Enter the weight of the item you received.");
    if (Number.isNaN(x) || x < 0) return setErr("Extra paid must be 0 or more.");
    setErr(null);
    await onSubmit({ date, gramsOut: g, rupeesOut: r, holdingName: name.trim(), form, purity, weightGrams: w!, extraPaid: x, closePlan: takesAll && close });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-muted">
        {jeweller
          ? "Record what you took home at maturity. The plan's balance moves into a new holding, so it's counted once."
          : "Record grams delivered as a coin or bar. Those grams leave the plan and become a holding."}
      </p>
      <Field label="Date"><Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Grams out of plan" hint={`In plan: ${formatGrams(ledger.grams, 4)}`}><Input inputMode="decimal" value={gramsOut} onChange={(e) => setGramsOut(e.target.value)} /></Field>
        <Field label="Rupees out of plan" hint={`Held: ${formatINR(ledger.rupees)}`}><Input inputMode="decimal" value={rupeesOut} onChange={(e) => setRupeesOut(e.target.value)} /></Field>
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <Field label="Item name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bangle" /></Field>
        <Field label="Type">
          <Select value={form} onChange={(e) => setForm(e.target.value as HoldingForm)}>
            <option value="jewellery">Jewellery</option><option value="coin">Coin</option><option value="bar">Bar</option><option value="other">Other</option>
          </Select>
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Purity">
          <Select value={purity} onChange={(e) => setPurity(e.target.value as Purity)}>
            {puritiesFor(plan.metal).map((p) => <option key={p.code} value={p.code}>{p.code}</option>)}
          </Select>
        </Field>
        <Field label="Weight (g)"><Input inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} /></Field>
        <Field label="Extra paid ₹" hint="Making, GST"><Input inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="0" /></Field>
      </div>
      <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm">
        The holding&apos;s cost will be <strong className="num">{formatINR(cost + (num(extra) || 0))}</strong>: {formatINR(cost)} you paid into the plan for this{num(extra) ? ` + ${formatINR(num(extra)!)} extra` : ""}. Any bonus shows up as profit.
      </p>
      {takesAll && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={close} onChange={(e) => setClose(e.target.checked)} className="h-4 w-4 accent-[var(--gold)]" />
          Close the plan (everything is taken out)
        </label>
      )}
      {err && <p className="text-sm text-neg">{err}</p>}
      <div className="flex gap-2">
        <Button type="submit" className="flex-1">Create holding</Button>
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
