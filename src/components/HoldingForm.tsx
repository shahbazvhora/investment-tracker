"use client";

import { useState } from "react";
import { gstIncluded } from "@/lib/calc";
import { formatINR } from "@/lib/format";
import { puritiesFor } from "@/lib/purity";
import type { CostBreakdown, Holding, HoldingForm as Form, HoldingOrigin, Metal, Purity } from "@/lib/types";
import { Button, Field, Input, Segmented, Select, parseAmount } from "./ui";

export type HoldingDraft = Omit<Holding, "id" | "profileId" | "createdAt" | "updatedAt">;

const FORMS: { value: Form; label: string }[] = [
  { value: "jewellery", label: "Jewellery" }, { value: "coin", label: "Coin" }, { value: "bar", label: "Bar" },
  { value: "digital", label: "Digital" }, { value: "other", label: "Other" },
];
const ORIGINS: { value: HoldingOrigin; label: string }[] = [
  { value: "purchase", label: "Bought it" },
  { value: "gift", label: "Gift / inherited" },
  { value: "jeweller-scheme", label: "Redeemed from a jeweller scheme" },
  { value: "digital-sip", label: "Converted from digital gold/silver" },
];

const str = (n?: number) => (n === undefined ? "" : String(n));

export function HoldingForm({ initial, onSubmit, onCancel }: {
  initial?: Holding;
  onSubmit: (d: HoldingDraft) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [metal, setMetal] = useState<Metal>(initial?.metal ?? "gold");
  const [purity, setPurity] = useState<Purity>(initial?.purity ?? "22K");
  const [form, setForm] = useState<Form>(initial?.form ?? "jewellery");
  const [name, setName] = useState(initial?.name ?? "");
  const [weight, setWeight] = useState(str(initial?.weightGrams));
  const [date, setDate] = useState(initial?.purchaseDate ?? "");
  const [paid, setPaid] = useState(str(initial?.totalPaid));
  const [metalValue, setMetalValue] = useState(str(initial?.cost?.metalValue));
  const [making, setMaking] = useState(str(initial?.cost?.makingCharges));
  const [gst, setGst] = useState(str(initial?.cost?.gst));
  const [other, setOther] = useState(str(initial?.cost?.other));
  const [origin, setOrigin] = useState<HoldingOrigin>(initial?.origin ?? "purchase");
  const [deduction, setDeduction] = useState(str(initial?.saleDeductionPct));
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [showCost, setShowCost] = useState(!!initial?.cost);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function changeMetal(m: Metal) {
    setMetal(m);
    setPurity(m === "gold" ? "22K" : "999");
  }

  const paidN = parseAmount(paid);
  const parts = [metalValue, making, gst, other].map(parseAmount);
  const partsSum = parts.reduce<number>((s, p) => s + (p && !Number.isNaN(p) ? p : 0), 0);
  const anyPart = parts.some((p) => p !== undefined);
  const gap = paidN !== undefined && !Number.isNaN(paidN) && anyPart ? paidN - partsSum : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const w = parseAmount(weight);
    if (!name.trim()) errs.name = "Give it a name, e.g. \"Mangalsutra\".";
    if (w === undefined || Number.isNaN(w) || w <= 0) errs.weight = "Enter the weight in grams.";
    if (paidN === undefined || Number.isNaN(paidN) || paidN < 0) errs.paid = "Enter what you paid in total (0 for a gift).";
    if (parts.some((p) => p !== undefined && (Number.isNaN(p) || p < 0))) errs.cost = "Cost parts must be positive amounts.";
    const d = parseAmount(deduction);
    if (d !== undefined && (Number.isNaN(d) || d < 0 || d > 50)) errs.deduction = "Use 0 to 50%.";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    const [mv, mk, g, o] = parts;
    const cost: CostBreakdown | undefined = anyPart ? { metalValue: mv, makingCharges: mk, gst: g, other: o } : undefined;
    await onSubmit({
      metal, purity, form, name: name.trim(), weightGrams: w!, purchaseDate: date || undefined, totalPaid: paidN!,
      cost, origin, saleDeductionPct: d, notes: notes.trim() || undefined,
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={metal} onChange={changeMetal} options={[{ value: "gold", label: "Gold" }, { value: "silver", label: "Silver" }]} />
        <Select value={purity} onChange={(e) => setPurity(e.target.value as Purity)} className="w-auto flex-1" aria-label="Purity">
          {puritiesFor(metal).map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}
        </Select>
      </div>

      <div className="grid grid-cols-[1fr_auto] gap-3">
        <Field label="Name" error={errors.name}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={metal === "gold" ? "e.g. Bangles" : "e.g. Silver coins"} />
        </Field>
        <Field label="Type">
          <Select value={form} onChange={(e) => setForm(e.target.value as Form)}>
            {FORMS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </Select>
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Weight (grams)" error={errors.weight} hint="Gross weight of the metal.">
          <Input inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="10.215" />
        </Field>
        <Field label="Purchase date" hint="Optional">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>

      <Field label="Total paid (₹)" error={errors.paid} hint="Everything you paid: metal, making charges, GST.">
        <Input inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} placeholder="1,40,000" />
      </Field>

      <div className="rounded-xl border border-line">
        <button type="button" className="flex w-full items-center justify-between px-3 py-2.5 text-sm font-medium" onClick={() => setShowCost((s) => !s)} aria-expanded={showCost}>
          Cost breakdown (optional) <span className="text-muted">{showCost ? "−" : "+"}</span>
        </button>
        {showCost && (
          <div className="space-y-3 border-t border-line p-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Metal value"><Input inputMode="decimal" value={metalValue} onChange={(e) => setMetalValue(e.target.value)} /></Field>
              <Field label="Making charges"><Input inputMode="decimal" value={making} onChange={(e) => setMaking(e.target.value)} /></Field>
              <Field label="GST"><Input inputMode="decimal" value={gst} onChange={(e) => setGst(e.target.value)} /></Field>
              <Field label="Other (hallmark, stones)"><Input inputMode="decimal" value={other} onChange={(e) => setOther(e.target.value)} /></Field>
            </div>
            {errors.cost && <p className="text-xs text-neg">{errors.cost}</p>}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Button
                variant="outline"
                className="min-h-8 px-3 text-xs"
                disabled={paidN === undefined || Number.isNaN(paidN)}
                onClick={() => setGst(String(Math.round(gstIncluded(paidN!) * 100) / 100))}
              >
                GST = 3% of total
              </Button>
              {gap !== null && (
                <span className={Math.abs(gap) < 1 ? "text-pos" : "text-warn"}>
                  {Math.abs(gap) < 1 ? "Adds up to the total ✓" : gap > 0 ? `${formatINR(gap)} not accounted for` : `${formatINR(-gap)} more than the total`}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      <Field label="Where did it come from?" hint="Metal redeemed from a scheme or app is counted here, not in the scheme as well.">
        <Select value={origin} onChange={(e) => setOrigin(e.target.value as HoldingOrigin)}>
          {ORIGINS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Sale deduction (%)" error={errors.deduction} hint="Blank = your default.">
          <Input inputMode="decimal" value={deduction} onChange={(e) => setDeduction(e.target.value)} />
        </Field>
        <Field label="Notes">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Bill no., shop" />
        </Field>
      </div>

      <div className="flex gap-2 pt-1">
        <Button type="submit" className="flex-1">{initial ? "Save changes" : "Add holding"}</Button>
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
