"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useRef, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { ConvertForm, EntryForm, PlanForm, type EntryDraft, type PlanDraft } from "@/components/PlanForms";
import { RateStatus } from "@/components/RateStatus";
import { Badge, Button, Card, Change, Input, Modal, SampleBanner, SectionTitle, XirrText, cx, parseAmount } from "@/components/ui";
import { csvToEntries, entriesToCsv } from "@/lib/backup";
import { deletePlan, newId } from "@/lib/db";
import { formatDate, formatGrams, formatINR, formatPct, timeAgo } from "@/lib/format";
import { METAL_LABEL } from "@/lib/purity";
import { convertToHolding } from "@/lib/repo";
import { maturityDate, planMetrics, planSchedule, type DueStatus } from "@/lib/sip";
import type { PlanEntry, PlanEntryType } from "@/lib/types";

export default function PlanPage() {
  return (
    <Suspense>
      <PlanDetail />
    </Suspense>
  );
}

type Dialog = { kind: "entry"; type: PlanEntryType; entry?: PlanEntry } | { kind: "edit" } | { kind: "convert" } | null;

const STATUS_STYLE: Record<DueStatus, string> = {
  paid: "bg-pos/15 text-pos border-pos/30",
  missed: "bg-neg/10 text-neg border-neg/30",
  due: "bg-gold-soft text-gold border-gold/50",
  upcoming: "bg-surface-2 text-muted border-line",
};

function PlanDetail() {
  const { db, plans, planEntries, holdings, rates, today, now } = useApp();
  const id = useSearchParams().get("id");
  const router = useRouter();
  const plan = plans.find((p) => p.id === id);
  const entries = useMemo(() => planEntries.filter((e) => e.planId === id), [planEntries, id]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [sellRate, setSellRate] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  if (!plan) {
    return (
      <Card className="py-10 text-center">
        <p className="font-medium">Plan not found</p>
        <Link href="/sip" className="mt-3 inline-block text-gold underline">Back to SIP</Link>
      </Card>
    );
  }

  const m = planMetrics(plan, entries, rates, today);
  const L = m.ledger;
  const schedule = planSchedule(plan, entries, today);
  const maturity = maturityDate(plan);
  const daysToMaturity = maturity ? Math.round((Date.parse(maturity) - Date.parse(today)) / 86400000) : null;
  const holdingName = (hid?: string) => holdings.find((h) => h.id === hid)?.name;
  const isSample = entries.some((e) => e.note === "sample");

  async function saveEntry(d: EntryDraft) {
    if (dialog?.kind !== "entry" || !plan) return;
    if (dialog.entry) await db.planEntries.put({ ...dialog.entry, ...d });
    else await db.planEntries.add({ ...d, id: newId(), planId: plan.id, profileId: plan.profileId });
    setDialog(null);
  }

  async function savePlan(d: PlanDraft) {
    if (!plan) return;
    await db.plans.put({ ...plan, ...d, updatedAt: new Date().toISOString() });
    setDialog(null);
  }

  async function saveSellRate(e: React.FormEvent) {
    e.preventDefault();
    const v = parseAmount(sellRate);
    if (!plan || v === undefined || Number.isNaN(v) || v <= 0) return setMsg("Enter the app's sell price per gram.");
    await db.plans.put({ ...plan, appSellRate: { pricePerGram: v, date: today, recordedAt: new Date().toISOString() }, updatedAt: new Date().toISOString() });
    setSellRate("");
    setMsg(null);
  }

  async function importCsv(ev: React.ChangeEvent<HTMLInputElement>) {
    const f = ev.target.files?.[0];
    ev.target.value = "";
    if (!f || !plan) return;
    const { entries: es, errors } = csvToEntries(await f.text(), plan, newId);
    await db.planEntries.bulkAdd(es);
    setMsg(`Added ${es.length} entr${es.length === 1 ? "y" : "ies"}.${errors.length ? ` Skipped ${errors.length}: ${errors.slice(0, 3).join("; ")}` : ""}`);
  }

  function exportCsv() {
    if (!plan) return;
    const url = URL.createObjectURL(new Blob([entriesToCsv(entries)], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: `${plan.name}-instalments.csv` }).click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <Link href="/sip" className="text-sm text-muted hover:text-ink">← SIP & schemes</Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={plan.metal}>{METAL_LABEL[plan.metal]} {plan.purity}</Badge>
            <Badge>{plan.kind === "jeweller" ? "Jeweller scheme" : "Digital"}</Badge>
            {plan.status === "closed" && <Badge>closed</Badge>}
          </div>
          <h1 className="mt-2 font-display text-2xl font-semibold">{plan.name}</h1>
          <p className="text-sm text-muted">
            {[plan.provider, `${formatINR(plan.monthlyAmount)} on day ${plan.dayOfMonth}`, `since ${formatDate(plan.startDate)}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex gap-1">
          <Button variant="outline" onClick={() => setDialog({ kind: "edit" })}>Edit</Button>
          <Button variant="danger" onClick={async () => {
            if (confirm(`Delete "${plan.name}" and its ${entries.length} entries? Holdings created from it are kept.`)) { await deletePlan(db, plan.id); router.push("/sip"); }
          }}>Delete</Button>
        </div>
      </div>

      {isSample && <SampleBanner>These instalments are examples.</SampleBanner>}

      {/* Numbers */}
      <Card>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Num label="Value now" value={m.marketValue !== null ? formatINR(m.marketValue) : "—"} sub={m.marketValue === null ? `Needs a ${plan.purity} rate` : undefined} />
          <Num label="Paid in" value={formatINR(m.openCost)} sub={`${L.payments} payment${L.payments === 1 ? "" : "s"}`} />
          <Num label="Profit / loss" value={<Change amount={m.profitLoss} />} sub={m.profitLossPct !== null ? formatPct(m.profitLossPct) : undefined} />
          <Num label="XIRR" value={<XirrText value={m.xirr} days={m.xirrDays} />} />
        </div>
        <div className="mt-5 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
          <Balance
            title="Booked as metal"
            value={formatGrams(L.grams, 4)}
            lines={[
              `${formatGrams(m.pureGrams)} pure`,
              m.avgCostPerGram ? `Average cost ${formatINR(m.avgCostPerGram)}/g (all-in)` : null,
              m.avgBuyRate ? `Average buy rate ${formatINR(m.avgBuyRate)}/g before GST` : null,
              m.metalValue ? `Worth ${formatINR(m.metalValue)} at ${formatINR(m.rate!.pricePerGram)}/g` : null,
            ]}
          />
          <Balance
            title="Held as rupees"
            value={formatINR(L.rupees)}
            lines={[
              L.rupees > 0 ? "Not gold yet: turned into metal at the rate on the day you redeem." : "Nothing held as rupees.",
            ]}
          />
        </div>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
          {L.gstPaid > 0 && <span>GST paid <span className="num text-ink">{formatINR(L.gstPaid)}</span></span>}
          {L.bonusReceived > 0 && <span>Bonus received <span className="num text-pos">{formatINR(L.bonusReceived)}</span></span>}
          {m.realised !== 0 && <span>Realised on sales <Change amount={m.realised} /></span>}
          {L.costConverted > 0 && <span>Moved to holdings at cost <span className="num text-ink">{formatINR(L.costConverted)}</span></span>}
        </div>
        {m.rate && L.grams > 0 && <div className="mt-3"><RateStatus rate={m.rate} /></div>}
      </Card>

      {/* Maturity / sell rate */}
      {plan.kind === "jeweller" && maturity && (
        <Card>
          <SectionTitle title="Maturity" />
          <p className="text-lg font-semibold">{formatDate(maturity)} {daysToMaturity !== null && <span className="text-sm font-normal text-muted">({daysToMaturity > 0 ? `in ${daysToMaturity} days` : daysToMaturity === 0 ? "today" : "matured"})</span>}</p>
          {plan.bonusNote && <p className="mt-1 text-sm text-muted">Bonus: {plan.bonusNote}</p>}
          {plan.expectedBonus ? (
            <p className="mt-1 text-sm text-muted">
              Expected bonus <span className="num text-ink">{formatINR(plan.expectedBonus)}</span>. It isn&apos;t in the value above until you record it. With it, the plan would be worth <span className="num text-ink">{m.marketValue !== null ? formatINR(m.marketValue + plan.expectedBonus) : "—"}</span> today.
            </p>
          ) : null}
        </Card>
      )}

      {plan.kind === "digital" && (
        <Card>
          <SectionTitle title="App's sell rate" hint="What the app pays you per gram if you sell. It's usually below the buy price." />
          {plan.appSellRate ? (
            <p className="text-sm">
              <span className="num text-lg font-semibold">{formatINR(plan.appSellRate.pricePerGram)}</span>/g · <span className="text-muted">entered {timeAgo(plan.appSellRate.recordedAt, now)}</span>
              {m.saleValue !== null && <> · You&apos;d get about <strong className="num">{formatINR(m.saleValue)}</strong> if you sold today</>}
            </p>
          ) : (
            <p className="text-sm text-muted">Not entered, so the sale value is unknown. Check the sell price in your app.</p>
          )}
          <form onSubmit={saveSellRate} className="mt-3 flex gap-2">
            <Input inputMode="decimal" value={sellRate} onChange={(e) => setSellRate(e.target.value)} placeholder="Sell rate ₹/g" className="max-w-44" />
            <Button type="submit" variant="outline">Save</Button>
          </form>
        </Card>
      )}

      {/* Calendar */}
      <Card>
        <SectionTitle
          title="Instalment calendar"
          hint="Each box is one month: green means paid, red missed, gold due now, grey coming up."
          action={plan.status === "active" ? <Button onClick={() => setDialog({ kind: "entry", type: "payment" })}>+ Payment</Button> : undefined}
        />
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {schedule.map((s) => (
            <div key={s.month} className={cx("rounded-xl border px-2 py-2 text-center", STATUS_STYLE[s.status])} title={s.entries.map((e) => `${formatDate(e.date)}: ${formatINR(e.amount)}`).join("\n")}>
              <p className="text-[11px] font-medium uppercase">{formatDate(`${s.month}-01`).replace(/^1 /, "")}</p>
              <p className="num text-sm font-semibold">{s.paid ? formatINR(s.paid) : s.status === "upcoming" ? `#${s.index}` : s.status}</p>
            </div>
          ))}
        </div>
      </Card>

      {/* Entries */}
      <Card>
        <SectionTitle title="All entries" hint="Payments, bonuses and withdrawals, with the balance after each." />
        <div className="mb-3 flex flex-wrap gap-2">
          <Button variant="outline" className="min-h-9" onClick={() => setDialog({ kind: "entry", type: "payment" })}>+ Payment</Button>
          <Button variant="outline" className="min-h-9" onClick={() => setDialog({ kind: "entry", type: "bonus" })}>+ Bonus</Button>
          <Button variant="outline" className="min-h-9" disabled={L.grams + L.rupees <= 0} onClick={() => setDialog({ kind: "entry", type: "withdrawal" })}>Sell</Button>
          <Button variant="outline" className="min-h-9" disabled={L.grams + L.rupees <= 0} onClick={() => setDialog({ kind: "convert" })}>
            {plan.kind === "jeweller" ? "Redeem into jewellery" : "Convert to coin/bar"}
          </Button>
          <Button variant="ghost" className="min-h-9" onClick={() => fileRef.current?.click()}>Import CSV</Button>
          <Button variant="ghost" className="min-h-9" disabled={!entries.length} onClick={exportCsv}>Export CSV</Button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={importCsv} />
        </div>
        <p className="mb-3 text-xs text-muted">CSV columns: date, type (payment/bonus/withdrawal), amount, mode (rupees/grams), grams, rate, gst, rupeesOut, note.</p>
        {msg && <p className="mb-3 text-sm text-warn">{msg}</p>}
        {L.rows.length === 0 ? (
          <p className="text-sm text-muted">No entries yet. Add your past instalments to see your average cost and returns.</p>
        ) : (
          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[600px] text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-muted">
                <tr><th className="px-4 py-2 sm:px-2">Date</th><th className="px-2">Type</th><th className="px-2 text-right">₹</th><th className="px-2 text-right">Grams</th><th className="px-2 text-right">Rate</th><th className="px-2 text-right">Balance after</th><th /></tr>
              </thead>
              <tbody>
                {[...L.rows].reverse().map(({ entry: e, grams, rupees }) => (
                  <tr key={e.id} className="border-t border-line align-top">
                    <td className="whitespace-nowrap px-4 py-2 sm:px-2">{formatDate(e.date)}</td>
                    <td className="px-2 py-2">
                      <span className={cx("font-medium", e.type === "bonus" && "text-pos", e.type === "withdrawal" && "text-warn")}>{e.type === "withdrawal" ? (e.holdingId ? "converted" : "sold") : e.type}</span>
                      <span className="block text-xs text-muted">{e.type === "withdrawal" ? (e.holdingId ? `→ ${holdingName(e.holdingId) ?? "deleted holding"}` : "") : `as ${e.mode}`}{e.note && e.note !== "sample" ? ` · ${e.note}` : ""}</span>
                    </td>
                    <td className="num px-2 py-2 text-right">{e.type === "withdrawal" ? (e.rupeesOut ? `−${formatINR(e.rupeesOut)}` : e.amount ? `+${formatINR(e.amount)}` : "—") : formatINR(e.amount)}{e.gst ? <span className="block text-xs text-muted">GST {formatINR(e.gst, { decimals: 2 })}</span> : null}</td>
                    <td className="num px-2 py-2 text-right">{e.grams ? `${e.type === "withdrawal" ? "−" : ""}${e.grams.toFixed(4)}` : "—"}</td>
                    <td className="num px-2 py-2 text-right">{e.rate ? formatINR(e.rate) : "—"}</td>
                    <td className="num whitespace-nowrap px-2 py-2 text-right text-xs">{grams > 0 && <span className="block">{grams.toFixed(4)} g</span>}{rupees > 0 && <span className="block">{formatINR(rupees)}</span>}{grams <= 0 && rupees <= 0 && "0"}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-right">
                      {!e.holdingId && <button type="button" className="rounded px-2 py-1 text-xs hover:bg-surface-2" onClick={() => setDialog({ kind: "entry", type: e.type, entry: e })}>Edit</button>}
                      <button type="button" className="rounded px-2 py-1 text-xs text-neg hover:bg-neg/10" onClick={() => confirm(e.holdingId ? "Delete this conversion? The holding it created stays. Delete that too, or the metal will be counted twice." : "Delete this entry?") && db.planEntries.delete(e.id)}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={dialog !== null}
        title={dialog?.kind === "edit" ? "Edit plan" : dialog?.kind === "convert" ? (plan.kind === "jeweller" ? "Redeem into jewellery" : "Convert to coin/bar") : dialog?.kind === "entry" ? (dialog.entry ? "Edit entry" : { payment: "Add payment", bonus: "Add bonus", withdrawal: "Sell / withdraw" }[dialog.type]) : ""}
        onClose={() => setDialog(null)}
      >
        {dialog?.kind === "edit" && <PlanForm initial={plan} today={today} onSubmit={savePlan} onCancel={() => setDialog(null)} />}
        {dialog?.kind === "entry" && (
          <EntryForm plan={plan} ledger={L} initial={dialog.entry} initialType={dialog.type} today={today} onSubmit={saveEntry} onCancel={() => setDialog(null)} />
        )}
        {dialog?.kind === "convert" && (
          <ConvertForm
            plan={plan} entries={entries} ledger={L} today={today} onCancel={() => setDialog(null)}
            onSubmit={async (input) => { await convertToHolding(db, plan, input); setDialog(null); setMsg(`Created holding "${input.holdingName}". Find it in Holdings.`); }}
          />
        )}
      </Modal>
    </div>
  );
}

function Num({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
      <p className="num mt-1 truncate text-xl font-semibold">{value}</p>
      {sub && <p className="num text-xs text-muted">{sub}</p>}
    </div>
  );
}

function Balance({ title, value, lines }: { title: string; value: string; lines: (string | null)[] }) {
  return (
    <div className="rounded-xl bg-surface-2 p-3">
      <p className="text-xs uppercase tracking-wide text-muted">{title}</p>
      <p className="num mt-1 text-lg font-semibold">{value}</p>
      {lines.filter(Boolean).map((l) => <p key={l} className="text-xs text-muted">{l}</p>)}
    </div>
  );
}
