"use client";

import { useState } from "react";
import { useApp } from "@/components/AppProvider";
import { IntlCard, PriceHistoryChart } from "@/components/Market";
import { MarketTabs } from "@/components/MarketTabs";
import { SourceBadge } from "@/components/RateStatus";
import { Button, Card, Field, Input, SectionTitle } from "@/components/ui";
import { parseAmount } from "@/components/ui";
import { latestRate } from "@/lib/calc";
import { newId } from "@/lib/db";
import { formatDate, formatDateTime, formatINR, todayIST } from "@/lib/format";
import { METAL_LABEL, PURITIES } from "@/lib/purity";
import type { Purity, RateEntry } from "@/lib/types";

export default function RatesPage() {
  const { db, rates, now } = useApp();
  const [date, setDate] = useState(() => todayIST(now));
  const [values, setValues] = useState<Partial<Record<Purity, string>>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showAll, setShowAll] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const entries: RateEntry[] = [];
    for (const p of PURITIES) {
      const n = parseAmount(values[p.code] ?? "");
      if (n === undefined) continue;
      if (Number.isNaN(n) || n <= 0) return setMsg({ ok: false, text: `${METAL_LABEL[p.metal]} ${p.label}: enter a positive price per gram.` });
      const last = latestRate(rates, p.metal, p.code);
      // Guard against typos like per-10g or per-kg prices entered as per gram.
      if (last && (n > last.pricePerGram * 1.5 || n < last.pricePerGram / 1.5)) {
        if (!confirm(`${METAL_LABEL[p.metal]} ${p.label}: ${formatINR(n)}/g is very different from the last rate ${formatINR(last.pricePerGram)}/g. Save anyway?`)) return;
      }
      entries.push({ id: newId(), metal: p.metal, purity: p.code, pricePerGram: n, date, recordedAt: new Date().toISOString(), source: "manual" });
    }
    if (!entries.length) return setMsg({ ok: false, text: "Enter at least one rate." });
    await db.rates.bulkAdd(entries);
    setValues({});
    setMsg({ ok: true, text: `Saved ${entries.length} rate${entries.length > 1 ? "s" : ""} for ${formatDate(date)}.` });
  }

  const history = [...rates].sort((a, b) => (a.date === b.date ? b.recordedAt.localeCompare(a.recordedAt) : b.date.localeCompare(a.date)));
  const shown = showAll ? history : history.slice(0, 30);

  return (
    <div className="space-y-5">
      <MarketTabs />
      <div>
        <h1 className="font-display text-2xl font-semibold">Rates</h1>
        <p className="text-sm text-muted">Indian retail rates are entered by you. International prices update automatically, for reference and history.</p>
      </div>

      <Card>
        <SectionTitle title="Price history" />
        <PriceHistoryChart />
      </Card>

      <IntlCard />

      <Card>
        <SectionTitle
          title="Enter rates"
          hint="Use the Indian retail rate per gram from your jeweller or a trusted Indian source. Don't enter an international price converted to rupees: it leaves out import duty and local premiums."
        />
        <form onSubmit={save} className="space-y-4">
          <Field label="Rate date">
            <Input type="date" value={date} max={todayIST(now)} onChange={(e) => setDate(e.target.value)} className="max-w-52" />
          </Field>
          {(["gold", "silver"] as const).map((metal) => (
            <div key={metal}>
              <p className="mb-2 text-sm font-semibold">{METAL_LABEL[metal]} <span className="font-normal text-muted">₹ per gram</span></p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {PURITIES.filter((p) => p.metal === metal).map((p) => {
                  const last = latestRate(rates, p.metal, p.code);
                  const typed = parseAmount(values[p.code] ?? "");
                  return (
                    <Field
                      key={p.code}
                      label={p.label}
                      hint={metal === "silver" && typed && !Number.isNaN(typed) ? `= ${formatINR(typed * 1000)}/kg` : last ? `Last: ${formatINR(last.pricePerGram)}` : "No rate yet"}
                    >
                      <Input inputMode="decimal" placeholder="—" value={values[p.code] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [p.code]: e.target.value }))} />
                    </Field>
                  );
                })}
              </div>
            </div>
          ))}
          <p className="text-xs text-muted">Each purity is priced on its own. A 22K holding is only valued with a 22K rate, never worked out from 24K.</p>
          {msg && <p className={msg.ok ? "text-sm text-pos" : "text-sm text-neg"}>{msg.text}</p>}
          <Button type="submit">Save rates</Button>
        </form>
      </Card>

      <Card>
        <SectionTitle title="Saved rates" hint="Every rate is kept with its source and the time it was saved." />
        {history.length === 0 ? (
          <p className="text-sm text-muted">No rates saved yet.</p>
        ) : (
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-muted">
                <tr><th className="px-4 py-2 sm:px-2">Date</th><th className="px-2">Metal</th><th className="px-2 text-right">₹/g</th><th className="px-2">Source</th><th className="px-2">Saved</th><th /></tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className="border-t border-line">
                    <td className="whitespace-nowrap px-4 py-2 sm:px-2">{formatDate(r.date)}</td>
                    <td className="whitespace-nowrap px-2">{METAL_LABEL[r.metal]} {r.purity}</td>
                    <td className="num px-2 text-right font-medium">{formatINR(r.pricePerGram, { decimals: r.pricePerGram < 1000 ? 2 : 0 })}</td>
                    <td className="px-2"><SourceBadge source={r.source} /></td>
                    <td className="whitespace-nowrap px-2 text-xs text-muted">{formatDateTime(r.recordedAt)}</td>
                    <td className="px-2 text-right">
                      <button type="button" className="rounded px-2 py-1 text-xs text-neg hover:bg-neg/10" onClick={() => confirm("Delete this rate?") && db.rates.delete(r.id)}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {history.length > 30 && <Button variant="ghost" className="mt-2" onClick={() => setShowAll((s) => !s)}>{showAll ? "Show fewer" : `Show all ${history.length}`}</Button>}
      </Card>
    </div>
  );
}
