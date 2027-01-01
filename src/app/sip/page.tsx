"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { PlanForm, type PlanDraft } from "@/components/PlanForms";
import { Badge, Button, Card, Change, Modal, SampleBanner, SectionTitle, XirrText, cx } from "@/components/ui";
import { newId } from "@/lib/db";
import { formatDate, formatGrams, formatINR, formatPct } from "@/lib/format";
import { fullSummary } from "@/lib/portfolio";
import { METAL_LABEL } from "@/lib/purity";
import { goalEstimate, groupMetrics, planSchedule, type GroupMetrics, type PlanMetrics } from "@/lib/sip";
import type { Metal } from "@/lib/types";

const monthLabel = (ym: string) => formatDate(`${ym}-01`).replace(/^1 /, "");

export default function SipPage() {
  const { db, profile, holdings, plans, planEntries, rates, today } = useApp();
  const [adding, setAdding] = useState(false);
  const s = useMemo(
    () => fullSummary(holdings, plans, planEntries, rates, profile.defaultSaleDeductionPct, today),
    [holdings, plans, planEntries, rates, profile, today],
  );
  const jeweller = s.plans.filter((m) => m.plan.kind === "jeweller");
  const digital = s.plans.filter((m) => m.plan.kind === "digital");
  const all = groupMetrics(s.plans, today);
  const active = s.plans.filter((m) => m.plan.status === "active");
  const closed = s.plans.filter((m) => m.plan.status === "closed");

  async function add(d: PlanDraft) {
    const ts = new Date().toISOString();
    await db.plans.add({ ...d, id: newId(), profileId: profile.id, createdAt: ts, updatedAt: ts });
    setAdding(false);
  }

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">SIP & schemes</h1>
          <p className="text-sm text-muted">{active.length} active · {formatINR(all.monthly)} a month</p>
        </div>
        <Button onClick={() => setAdding(true)}>+ Add plan</Button>
      </div>

      {profile.isSample && <SampleBanner>The plans and instalments here are examples.</SampleBanner>}

      {plans.length === 0 ? (
        <Card className="py-10 text-center">
          <p className="font-medium">No savings plans yet</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted">Add a jeweller&apos;s monthly scheme or a digital gold/silver app to track instalments, average cost and returns.</p>
          <Button className="mt-4" onClick={() => setAdding(true)}>Add a plan</Button>
        </Card>
      ) : (
        <>
          <Card>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Big label="Value now" value={all.marketValue !== null ? formatINR(all.marketValue) : "—"} sub={all.marketValue === null ? "a rate is missing" : undefined} />
              <Big label="Paid in" value={formatINR(all.openCost)} sub={all.totalPaid !== all.openCost ? `${formatINR(all.totalPaid)} incl. redeemed` : undefined} />
              <Big label="Profit / loss" value={<Change amount={all.profitLoss} />} sub={all.profitLossPct !== null ? formatPct(all.profitLossPct) : undefined} />
              <Big label="Annual return (XIRR)" value={<XirrText value={all.xirr} days={all.xirrDays} />} />
            </div>
            <p className="mt-4 text-xs text-muted">
              XIRR is the yearly return that accounts for when each instalment was paid. It&apos;s shown once there are 3 months of history, because shorter periods swing wildly.
            </p>
          </Card>

          <Goals s={s} />

          {jeweller.length > 0 && digital.length > 0 && <Compare j={groupMetrics(jeweller, today)} d={groupMetrics(digital, today)} />}

          <div className="grid gap-4 lg:grid-cols-2">
            {active.map((m) => <PlanCard key={m.plan.id} m={m} />)}
          </div>
          {closed.length > 0 && (
            <div>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Closed</h2>
              <div className="grid gap-4 lg:grid-cols-2">{closed.map((m) => <PlanCard key={m.plan.id} m={m} />)}</div>
            </div>
          )}
        </>
      )}

      <Modal open={adding} title="Add plan" onClose={() => setAdding(false)}>
        <PlanForm today={today} onSubmit={add} onCancel={() => setAdding(false)} />
      </Modal>
    </div>
  );
}


function Goals({ s }: { s: ReturnType<typeof fullSummary> }) {
  const { profile, plans, rates, today } = useApp();
  const metals = (["gold", "silver"] as Metal[]).filter((m) => profile.goalPureGrams?.[m]);
  if (!metals.length) {
    return (
      <Card>
        <SectionTitle title="Goal" />
        <p className="text-sm text-muted">Set a goal, like 50 g of pure gold, to see how long your plans will take. <Link href="/settings" className="font-medium text-gold underline">Set a goal</Link></p>
      </Card>
    );
  }
  return (
    <Card>
      <SectionTitle title="Goal tracker" hint="Pure grams from holdings and plans. Rupees not yet turned into metal are not counted." action={<Link href="/settings" className="text-sm text-gold">Edit</Link>} />
      <div className="space-y-5">
        {metals.map((metal) => {
          const g = goalEstimate(profile.goalPureGrams![metal]!, s.byMetal[metal].pureGrams, plans.filter((p) => p.metal === metal), rates, today);
          const pct = Math.min((g.current / g.goal) * 100, 100);
          return (
            <div key={metal}>
              <div className="flex items-baseline justify-between">
                <p className="font-medium">{METAL_LABEL[metal]}: <span className="num">{formatGrams(g.current)}</span> <span className="text-muted">of {formatGrams(g.goal, 0)} pure</span></p>
                <span className="num text-sm text-muted">{pct.toFixed(0)}%</span>
              </div>
              <div className="mt-2 h-2.5 rounded-full bg-surface-2"><div className={cx("h-2.5 rounded-full", metal === "gold" ? "bg-gold" : "bg-silver")} style={{ width: `${pct}%` }} /></div>
              <p className="mt-2 text-sm text-muted">
                {g.remaining === 0
                  ? "Goal reached."
                  : g.months !== null
                    ? <>At about <span className="num">{formatGrams(g.monthlyPureGrams!)}</span> pure a month, you&apos;d reach it in <strong className="text-ink">{g.months} months ({monthLabel(g.reachBy!)})</strong>, if prices stay at today&apos;s rate. Price changes will move this date.</>
                    : g.missingRates.length
                      ? `Add a ${g.missingRates.map((p) => p.purity).join("/")} rate to estimate when you'll get there.`
                      : "Add an active plan to estimate when you'll get there."}
                {s.byMetal[metal].rupeesHeld > 0 && <> {formatINR(s.byMetal[metal].rupeesHeld)} held as rupees in schemes isn&apos;t counted until it&apos;s turned into metal.</>}
              </p>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Big({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
      <p className="num mt-1 truncate text-xl font-semibold">{value}</p>
      {sub && <p className="num text-xs text-muted">{sub}</p>}
    </div>
  );
}

function Compare({ j, d }: { j: GroupMetrics; d: GroupMetrics }) {
  const rows: { label: string; f: (g: GroupMetrics) => React.ReactNode }[] = [
    { label: "Monthly", f: (g) => formatINR(g.monthly) },
    { label: "Paid in", f: (g) => formatINR(g.openCost) },
    { label: "Metal (pure)", f: (g) => formatGrams(g.pureGrams) },
    { label: "Held as rupees", f: (g) => (g.rupees ? formatINR(g.rupees) : "—") },
    { label: "Cost per pure gram", f: (g) => (g.avgCostPerPureGram ? formatINR(g.avgCostPerPureGram) : "—") },
    { label: "GST paid", f: (g) => formatINR(g.gstPaid) },
    { label: "Bonus received", f: (g) => formatINR(g.bonusReceived) },
    { label: "Value now", f: (g) => (g.marketValue !== null ? formatINR(g.marketValue) : "—") },
    { label: "If sold / redeemed", f: (g) => (g.saleValue !== null ? formatINR(g.saleValue) : "needs sell rate") },
    { label: "Profit / loss", f: (g) => <Change amount={g.profitLoss} pct={g.profitLossPct} /> },
    { label: "XIRR", f: (g) => <XirrText value={g.xirr} days={g.xirrDays} /> },
  ];
  return (
    <Card>
      <SectionTitle title="Jeweller vs digital" hint="Side by side: what you put in, what it's worth, and what each gram of pure metal cost you (22K and 24K compared fairly)." />
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs uppercase tracking-wide text-muted"><th className="py-1.5" /><th className="py-1.5 text-right">Jeweller</th><th className="py-1.5 text-right">Digital</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-line">
              <td className="py-2 text-muted">{r.label}</td>
              <td className="num py-2 text-right">{r.f(j)}</td>
              <td className="num py-2 text-right">{r.f(d)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-muted">
        Jeweller schemes held as rupees carry no price risk until maturity, and the bonus is only counted once received. Digital grams follow the price daily, and selling back uses the app&apos;s own sell rate.
      </p>
    </Card>
  );
}

function PlanCard({ m }: { m: PlanMetrics }) {
  const { planEntries, today } = useApp();
  const p = m.plan;
  const sched = planSchedule(p, planEntries.filter((e) => e.planId === p.id), today, 0);
  const paid = sched.filter((x) => x.status === "paid").length;
  const missed = sched.filter((x) => x.status === "missed").length;
  const due = sched.find((x) => x.status === "due");
  return (
    <Link href={`/sip/plan?id=${p.id}`} className="block rounded-2xl border border-line bg-surface p-4 transition hover:border-gold/50 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={p.metal}>{METAL_LABEL[p.metal]} {p.purity}</Badge>
            <Badge>{p.kind === "jeweller" ? "Jeweller scheme" : "Digital"}</Badge>
            {p.status === "closed" && <Badge>closed</Badge>}
          </div>
          <h3 className="mt-2 truncate text-lg font-semibold">{p.name}</h3>
          <p className="text-sm text-muted">{formatINR(p.monthlyAmount)}/month · {paid} paid{p.tenureMonths ? ` of ${p.tenureMonths}` : ""}{missed ? ` · ${missed} missed` : ""}</p>
        </div>
        <div className="text-right">
          <p className="num text-lg font-semibold">{m.marketValue !== null ? formatINR(m.marketValue) : "—"}</p>
          <p className="text-sm"><Change amount={m.profitLoss} /></p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {m.ledger.grams > 0 && <span><span className="num font-medium">{formatGrams(m.ledger.grams, 4)}</span> <span className="text-muted">booked</span></span>}
        {m.ledger.rupees > 0 && <span><span className="num font-medium">{formatINR(m.ledger.rupees)}</span> <span className="text-muted">held as rupees</span></span>}
        {m.avgCostPerGram && <span className="text-muted">avg <span className="num text-ink">{formatINR(m.avgCostPerGram)}</span>/g</span>}
      </div>
      {due && p.status === "active" && <p className="mt-3 rounded-lg bg-gold-soft px-3 py-1.5 text-sm text-gold">Instalment due {formatDate(due.dueDate)}</p>}
    </Link>
  );
}
