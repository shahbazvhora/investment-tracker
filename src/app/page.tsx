"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useApp } from "@/components/AppProvider";
import { EstimateLine, IntlCard, useEstimateFactor } from "@/components/Market";
import { RateStatus } from "@/components/RateStatus";
import { Badge, Card, Change, SampleBanner, SectionTitle, XirrText, cx } from "@/components/ui";
import { dailyChange } from "@/lib/calc";
import { formatDate, formatGrams, formatINR, formatPct } from "@/lib/format";
import { fullSummary } from "@/lib/portfolio";
import { HEADLINE_RATES, METAL_LABEL, purityInfo } from "@/lib/purity";
import { planSchedule } from "@/lib/sip";
import type { Metal } from "@/lib/types";

export default function HomePage() {
  const { profile, holdings, plans, planEntries, rates, today } = useApp();
  const s = useMemo(
    () => fullSummary(holdings, plans, planEntries, rates, profile.defaultSaleDeductionPct, today),
    [holdings, plans, planEntries, rates, profile, today],
  );
  const t = s.total;
  const factor = useEstimateFactor();
  // ESTIMATE ONLY: value if your saved retail rates moved with the international price since you saved them.
  let estTotal = t.rupeesHeld, anyEst = false;
  for (const v of s.holdings.valuations) {
    if (v.marketValue === null) continue;
    const f = factor(v.holding.metal, v.holding.purity);
    if (f) anyEst = true;
    estTotal += v.marketValue * (f ?? 1);
  }
  for (const m of s.plans) {
    if (m.metalValue === null) continue;
    const f = factor(m.plan.metal, m.plan.purity);
    if (f && m.metalValue > 0) anyEst = true;
    estTotal += m.metalValue * (f ?? 1);
  }
  const count = holdings.length + plans.length;
  const usesSample = profile.isSample || rates.some((r) => r.source === "sample");
  const due = plans
    .filter((p) => p.status === "active")
    .flatMap((p) => planSchedule(p, planEntries.filter((e) => e.planId === p.id), today, 0)
      .filter((m) => m.status === "due")
      .map((m) => ({ plan: p, m })));
  const missed = plans
    .filter((p) => p.status === "active")
    .reduce((n, p) => n + planSchedule(p, planEntries.filter((e) => e.planId === p.id), today, 0).filter((m) => m.status === "missed").length, 0);

  return (
    <div className="space-y-5">
      {usesSample && (
        <SampleBanner>
          These holdings, plans or rates are examples. Add your own, then remove the sample in Settings.
        </SampleBanner>
      )}

      <Card className="relative overflow-hidden">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-gold-soft opacity-70" aria-hidden />
        <div className="relative">
          <p className="text-sm text-muted">Hi {profile.name.split(" ")[0]}, everything you hold is worth</p>
          {count === 0 ? (
            <div className="mt-2">
              <p className="font-display text-4xl font-semibold">₹0</p>
              <p className="mt-3 text-sm text-muted">You haven&apos;t added anything yet.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link href="/holdings?add=1" className="inline-flex rounded-xl bg-ink px-4 py-2.5 text-sm font-medium text-bg">Add a holding</Link>
                <Link href="/sip" className="inline-flex rounded-xl border border-line px-4 py-2.5 text-sm font-medium">Add a SIP / scheme</Link>
              </div>
            </div>
          ) : (
            <>
              <p className="num mt-1 font-display text-4xl font-semibold tracking-tight sm:text-5xl">{formatINR(t.marketValue)}</p>
              <p className="mt-1 text-sm text-muted">Market value at your latest saved rates{!t.complete && " (some items not included)"}</p>
              {anyEst && Math.round(estTotal) !== Math.round(t.marketValue) && (
                <p className="mt-2 text-sm">
                  <span className="rounded-full bg-warn-soft px-2 py-0.5 text-xs font-semibold text-warn">ESTIMATE</span>{" "}
                  <span className="num font-medium">≈ {formatINR(estTotal)}</span>{" "}
                  <span className="text-muted">if retail rates moved with the international price since you saved them. <Link href="/rates" className="text-gold underline">Update rates</Link></span>
                </p>
              )}

              <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Metric label="Profit / loss" value={<Change amount={t.profitLoss} />} sub={t.profitLossPct !== null ? formatPct(t.profitLossPct) : undefined} subTone={t.profitLoss} />
                <Metric label="You paid" value={<span className="num">{formatINR(t.paid)}</span>} sub={t.paid !== t.paidAll ? `${formatINR(t.paidAll)} incl. unvalued` : "all-in, with making & GST"} />
                <Metric label="If you sold today" value={<span className="num">{formatINR(t.saleValue)}</span>} sub="after deductions / app sell rate" />
                <Metric
                  label="Annual return"
                  value={<XirrText value={t.xirr} days={t.xirrDays} />}
                  sub={t.xirrExcluded ? `${t.xirrExcluded} holding${t.xirrExcluded > 1 ? "s" : ""} without a date left out` : "XIRR, by payment date"}
                />
              </div>

              {t.rupeesHeld > 0 && (
                <p className="mt-4 text-sm text-muted">
                  Includes <span className="num font-medium text-ink">{formatINR(t.rupeesHeld)}</span> held as rupees in jeweller schemes. It isn&apos;t metal yet, so it isn&apos;t in your grams.
                </p>
              )}
              {!t.complete && (
                <p className="mt-3 rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn">
                  No rate for: {t.unvaluedLabels.join(", ")}. <Link href="/rates" className="font-semibold underline">Add the rate</Link> to include them. We never guess a price.
                </p>
              )}
            </>
          )}
        </div>
      </Card>

      {(due.length > 0 || missed > 0) && (
        <Card>
          <SectionTitle title="Instalments" action={<Link href="/sip" className="text-sm text-gold">All plans</Link>} />
          <ul className="space-y-2">
            {due.map(({ plan, m }) => (
              <li key={plan.id + m.month}>
                <Link href={`/sip/plan?id=${plan.id}`} className="flex items-center justify-between rounded-xl bg-gold-soft px-3 py-2 text-sm">
                  <span><span className="font-medium text-gold">{plan.name}</span> <span className="text-muted">due {formatDate(m.dueDate)}</span></span>
                  <span className="num font-semibold">{formatINR(plan.monthlyAmount)}</span>
                </Link>
              </li>
            ))}
          </ul>
          {missed > 0 && <p className="mt-2 text-sm text-neg">{missed} past instalment{missed > 1 ? "s" : ""} not recorded. Add them if you paid.</p>}
        </Card>
      )}

      {count > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {(["gold", "silver"] as Metal[]).map((metal) => {
            const m = s.byMetal[metal];
            const goal = profile.goalPureGrams?.[metal];
            const has = holdings.some((h) => h.metal === metal) || plans.some((p) => p.metal === metal);
            if (!has && !goal) return null;
            const pct = goal ? Math.min((m.pureGrams / goal) * 100, 100) : null;
            return (
              <Card key={metal}>
                <Badge tone={metal}>{METAL_LABEL[metal]}</Badge>
                <p className="num mt-3 font-display text-3xl font-semibold">{formatGrams(m.pureGrams)}</p>
                <p className="text-sm text-muted">pure {metal} from holdings and plans</p>
                {has && (
                  <div className="mt-3 flex justify-between text-sm">
                    <span className="num">{formatINR(m.marketValue)}</span>
                    <Change amount={m.profitLoss} pct={m.profitLossPct} />
                  </div>
                )}
                {goal && pct !== null && (
                  <div className="mt-4">
                    <div className="flex justify-between text-xs text-muted">
                      <span>Goal: {formatGrams(goal, goal % 1 ? 3 : 0)} pure</span>
                      <span className="num">{pct.toFixed(0)}%</span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-surface-2" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
                      <div className={cx("h-2 rounded-full", metal === "gold" ? "bg-gold" : "bg-silver")} style={{ width: `${pct}%` }} />
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      {m.pureGrams >= goal ? "Goal reached." : <>{formatGrams(goal - m.pureGrams)} to go. <Link href="/sip" className="text-gold underline">When will I get there?</Link></>}
                    </p>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Card>
        <SectionTitle
          title="Today's rates"
          hint="Indian retail rates you saved, per gram. Change is against your last rate for an earlier day."
          action={<Link href="/rates" className="shrink-0 rounded-xl border border-line px-3 py-1.5 text-sm font-medium hover:bg-surface-2">Update</Link>}
        />
        <div className="grid gap-3 sm:grid-cols-3">
          {HEADLINE_RATES.map(({ metal, purity }) => {
            const d = dailyChange(rates, metal, purity);
            return (
              <div key={purity} className="rounded-xl border border-line p-3">
                <p className="text-sm font-medium">{METAL_LABEL[metal]} {purityInfo(purity).label}</p>
                {d ? (
                  <>
                    <p className="num mt-1 text-2xl font-semibold">{formatINR(d.latest.pricePerGram)}<span className="text-sm font-normal text-muted">/g</span></p>
                    <p className="mt-0.5 text-sm">
                      {d.change === null ? <span className="text-muted">No earlier rate to compare</span> : <Change amount={d.change} pct={d.changePct} />}
                    </p>
                    <div className="mt-2"><RateStatus rate={d.latest} /></div>
                    <EstimateLine rate={d.latest} />
                  </>
                ) : (
                  <p className="mt-2 text-sm text-muted">No rate saved. <Link href="/rates" className="font-medium text-gold underline">Enter it</Link></p>
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-3"><IntlCard /></div>
      </Card>
    </div>
  );
}

function Metric({ label, value, sub, subTone }: { label: string; value: React.ReactNode; sub?: string; subTone?: number }) {
  const tone = subTone === undefined ? "text-muted" : Math.round(subTone) > 0 ? "text-pos" : Math.round(subTone) < 0 ? "text-neg" : "text-muted";
  return (
    <div className="min-w-0">
      <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 truncate text-lg font-semibold">{value}</p>
      {sub && <p className={cx("num text-xs", tone)}>{sub}</p>}
    </div>
  );
}
