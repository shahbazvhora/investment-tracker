"use client";

import { useState } from "react";
import type { Profile } from "@/lib/types";
import { Button, Field, Input, parseAmount } from "./ui";

export type ProfileDraft = Omit<Profile, "id" | "createdAt">;

export function ProfileForm({ initial, submitLabel, onSubmit, onCancel }: {
  initial?: Partial<Profile>;
  submitLabel: string;
  onSubmit: (p: ProfileDraft) => void | Promise<void>;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [dob, setDob] = useState(initial?.dob ?? "");
  const [city, setCity] = useState(initial?.city ?? "");
  const [deduction, setDeduction] = useState(String(initial?.defaultSaleDeductionPct ?? 5));
  const [goalGold, setGoalGold] = useState(initial?.goalPureGrams?.gold?.toString() ?? "");
  const [goalSilver, setGoalSilver] = useState(initial?.goalPureGrams?.silver?.toString() ?? "");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const d = parseAmount(deduction);
    const gg = parseAmount(goalGold), gs = parseAmount(goalSilver);
    if (!name.trim()) return setError("Please enter a name.");
    if (d === undefined || Number.isNaN(d) || d < 0 || d > 50) return setError("Sale deduction should be between 0% and 50%.");
    if ([gg, gs].some((g) => g !== undefined && (Number.isNaN(g) || g <= 0))) return setError("Goals must be positive numbers of grams.");
    setError(null);
    await onSubmit({
      name: name.trim(),
      dob: dob || undefined,
      city: city.trim() || undefined,
      defaultSaleDeductionPct: d,
      goalPureGrams: { ...(gg ? { gold: gg } : {}), ...(gs ? { silver: gs } : {}) },
      isSample: initial?.isSample,
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Your name">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Asha" autoComplete="given-name" required />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date of birth" hint="Optional. Stays on this device.">
          <Input type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
        </Field>
        <Field label="City" hint="Optional. Rates differ by city.">
          <Input value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Mumbai" autoComplete="address-level2" />
        </Field>
      </div>
      <Field label="Jeweller's deduction when you sell (%)" hint="Used for the estimated sale value. You can change it for each holding.">
        <Input inputMode="decimal" value={deduction} onChange={(e) => setDeduction(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Gold goal (pure g)" hint="Optional, e.g. 50">
          <Input inputMode="decimal" value={goalGold} onChange={(e) => setGoalGold(e.target.value)} />
        </Field>
        <Field label="Silver goal (pure g)" hint="Optional, e.g. 1000">
          <Input inputMode="decimal" value={goalSilver} onChange={(e) => setGoalSilver(e.target.value)} />
        </Field>
      </div>
      {error && <p className="text-sm text-neg">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" className="flex-1">{submitLabel}</Button>
        {onCancel && <Button variant="outline" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
