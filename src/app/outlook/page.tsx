"use client";

import { useEffect, useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useApp } from "@/components/AppProvider";
import { MarketStatusLine, downsample } from "@/components/Market";
import { MarketTabs } from "@/components/MarketTabs";
import { Badge, Card, SectionTitle, Segmented, cx } from "@/components/ui";
import { latestRate } from "@/lib/calc";
import { formatDate, formatINR, formatNumberIN, formatPct } from "@/lib/format";
import { addDays } from "@/lib/market";
import {
  HORIZONS, MODELS, allModelsToday, breakEvenMove, outlook, whatIf, type HorizonKey, type ModelKey, type OutlookRange,
} from "@/lib/outlook";
import { priceSeries, type Point } from "@/lib/patterns";
import { fullSummary } from "@/lib/portfolio";
import { HEADLINE_RATES, METAL_LABEL } from "@/lib/purity";
import type { Metal } from "@/lib/types";

const tooltipStyle = { background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 12, fontSize: 12, color: "var(--ink)" };
const axis = { stroke: "var(--muted)", tick: { fontSize: 11 }, tickLine: false, axisLine: false } as const;
const rupeeTick = (v: number) => (v >= 1000 ? `₹${formatNumberIN(v / 1000, v >= 10000 ? 0 : 1)}k` : `₹${formatNumberIN(v, 0)}`);
const monthTick = (t: number) => new Date(t).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
const modelName = (k: ModelKey) => MODELS.find((m) => m.key === k)!.name;
const CALENDAR_DAYS: Record<HorizonKey, number> = { "1M": 30, "3M": 91, "12M": 365 };
const ADJ: Record<HorizonKey, string> = { "1M": "1-month", "3M": "3-month", "12M": "12-month" };
const pctTick = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(Math.round(v))}%`;

interface Computed {
  key: string;
  ranges: OutlookRange[] | null;
  models: Record<HorizonKey, ReturnType<typeof allModelsToday>>;
}

export default function OutlookPage() {
  const { market, rates, holdings, plans, planEntries, profile, today } = useApp();
  const [metal, setMetal] = useState<Metal>("gold");
  const [horizon, setHorizon] = useState<HorizonKey>("12M");
  const [move, setMove] = useState(0);
  const name = metal === "gold" ? "gold" : "silver";

  const points = useMemo(() => priceSeries(market, metal, "inr"), [market, metal]);
  const key = `${metal}:${points.length}:${points[points.length - 1]?.date ?? ""}`;

  // The backtest walks 30+ years of prices; run it after the first paint.
  const [computed, setComputed] = useState<Computed | null>(null);
  useEffect(() => {
    const id = setTimeout(() => {
      const models = {} as Computed["models"];
      for (const h of HORIZONS) models[h.key] = allModelsToday(points, h.days);
      setComputed({ key, ranges: outlook(points), models });
    }, 30);
    return () => clearTimeout(id);
  }, [key, points]);

  const summary = useMemo(
    () => fullSummary(holdings, plans, planEntries, rates, profile.defaultSaleDeductionPct, today),
    [holdings, plans, planEntries, rates, profile, today],
  );

  const ready = computed && computed.key === key;

  if (points.length < 800) {
    return (
      <div className="space-y-5">
        <MarketTabs />
        <Card className="py-10 text-center">
          <p className="font-medium">Loading price history…</p>
          <p className="mt-1 text-sm text-muted">The outlook needs at least three years of prices to test itself. History is downloading in the background.</p>
          <div className="mt-4 flex justify-center"><MarketStatusLine /></div>
        </Card>
      </div>
    );
  }

  const last = points[points.length - 1];
  const ranges = ready ? computed.ranges : null;
  const sel = ranges?.find((r) => r.horizon === horizon) ?? null;
  const twelve = ranges?.find((r) => r.horizon === "12M") ?? null;
  const covs = ranges?.map((r) => r.backtest.scores.find((s) => s.model === r.rangeModel)!.coverage * 100) ?? [];
  const coverage = covs.length
    ? Math.round(Math.min(...covs)) === Math.round(Math.max(...covs)) ? `${Math.round(covs[0])}%` : `${Math.round(Math.min(...covs))}–${Math.round(Math.max(...covs))}%`
    : null;
  const retail = HEADLINE_RATES.filter((h) => h.metal === metal)
    .map((h) => latestRate(rates, h.metal, h.purity))
    .filter((r): r is NonNullable<typeof r> => r !== null);

  // What-if: only this metal's price moves. Rupees held in schemes and the other metal stay put.
  const m = summary.byMetal[metal];
  const metalValue = m.marketValue - m.rupeesHeld;
  const otherValue = summary.total.marketValue - metalValue;
  const paid = summary.total.paid;
  const wi = whatIf(metalValue, otherValue, paid, move);
  const be = breakEvenMove(metalValue, otherValue, paid);

  return (
    <div className="space-y-5">
      <MarketTabs />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Outlook</h1>
          <p className="text-sm text-muted">Where {name} could be in 1, 3 and 12 months, based on how it has moved before.</p>
        </div>
        <Segmented value={metal} onChange={(v) => { setMetal(v); setMove(0); }} options={[{ value: "gold", label: "Gold" }, { value: "silver", label: "Silver" }]} />
      </div>

      <div className="rounded-2xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm">
        <strong>Ranges, not predictions.</strong> Not advice to buy or sell. Each range aims to hold 8 in 10 outcomes
        {coverage ? <>; in past tests the real price landed inside {coverage} of the time, so it will sometimes end up outside</> : null}. Based on the international price in rupees ({formatINR(last.v)}/g on {formatDate(last.date)}), not a jeweller&apos;s rate.
      </div>

      {!ready ? (
        <Card className="py-10 text-center text-sm text-muted" >Testing the models against {points[0].date.slice(0, 4)}–{last.date.slice(0, 4)} prices…</Card>
      ) : !ranges ? (
        <Card className="py-10 text-center text-sm text-muted">Not enough history yet.</Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3" data-testid="horizon-cards">
            {ranges.map((r) => {
              const mid = r.backtest.scores.find((s) => s.model === r.midModel)!;
              return (
                <Card key={r.horizon} className="space-y-3">
                  <div className="flex items-baseline justify-between">
                    <h2 className="font-semibold">In {r.label}</h2>
                    <span className="text-xs text-muted">by {formatDate(addDays(today, CALENDAR_DAYS[r.horizon]))}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 text-center">
                    {([["Low", r.loPct], ["Middle", r.midPct], ["High", r.hiPct]] as const).map(([label, pct]) => (
                      <div key={label} className={cx("rounded-xl px-1 py-2", label === "Middle" ? "bg-surface-2" : "")}>
                        <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
                        <div className={cx("num font-semibold", Math.round(pct * 10) > 0 ? "text-pos" : Math.round(pct * 10) < 0 ? "text-neg" : "")}>{formatPct(pct, { signed: true })}</div>
                        <div className="num text-xs text-muted">{formatINR(last.v * (1 + pct / 100))}</div>
                      </div>
                    ))}
                  </div>
                  {retail.length > 0 && (
                    <div className="space-y-0.5 text-xs text-muted">
                      {retail.map((rt) => (
                        <p key={rt.purity}>
                          <Badge tone="warn">ESTIMATE</Badge>{" "}
                          Your {rt.purity} rate {formatINR(rt.pricePerGram)} → <span className="num text-ink">{formatINR(rt.pricePerGram * (1 + r.loPct / 100))}–{formatINR(rt.pricePerGram * (1 + r.hiPct / 100))}</span>
                        </p>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-muted" data-testid={`mid-note-${r.horizon}`}>
                    {r.midModel === "flat"
                      ? "No model beat “price stays the same” here, so the middle is today’s price."
                      : `Middle from “${modelName(r.midModel)}”, which missed ${formatNumberIN(mid.skillVsFlat * 100, 0)}% less than “price stays the same” in past tests.`}
                  </p>
                </Card>
              );
            })}
          </div>

          <FanChart points={points} ranges={ranges} today={last.date} name={name} />

          <Card>
            <SectionTitle
              title="How well did this work before?"
              hint="Every month in the past, each model drew a range using only the prices known at that time. Here is how they scored."
              action={<Segmented value={horizon} onChange={setHorizon} options={HORIZONS.map((h) => ({ value: h.key, label: h.key }))} />}
            />
            {sel && <AccuracyChart range={sel} name={name} />}
            {sel && <ModelTable range={sel} models={computed.models[horizon]} />}
          </Card>
        </>
      )}

      <Card>
        <SectionTitle title="What if the price moves?" hint={`Move ${name}'s price and see what happens to everything you hold. Rupees waiting in schemes don't move.`} />
        {metalValue <= 0 ? (
          <p className="text-sm text-muted">No valued {name} yet. Add a holding and a {name} rate to try this.</p>
        ) : (
          <div className="space-y-4">
            <div>
              <div className="flex items-baseline justify-between text-sm">
                <label htmlFor="whatif" className="font-medium">{METAL_LABEL[metal]} price change</label>
                <span className={cx("num text-lg font-semibold", move > 0 ? "text-pos" : move < 0 ? "text-neg" : "")} data-testid="whatif-move">{formatPct(move, { signed: true, decimals: 0 })}</span>
              </div>
              <input id="whatif" type="range" min={-30} max={30} step={1} value={move} onChange={(e) => setMove(Number(e.target.value))} className="mt-2 w-full accent-[var(--series-1)]" />
              <div className="flex justify-between text-xs text-muted"><span>−30%</span><span>0</span><span>+30%</span></div>
              {twelve && (
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  <span className="text-muted">12-month range:</span>
                  {([["Low", twelve.loPct], ["Middle", twelve.midPct], ["High", twelve.hiPct]] as const).map(([label, pct]) => (
                    <button key={label} type="button" onClick={() => setMove(Math.max(-30, Math.min(30, Math.round(pct))))} className="rounded-full border border-line px-2 py-0.5 hover:bg-surface-2">
                      {label} {formatPct(pct, { signed: true, decimals: 0 })}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Value would be" value={formatINR(wi.value)} testid="whatif-value" />
              <Stat label="Change" value={formatINR(wi.change, { signed: true })} tone={Math.round(wi.change) > 0 ? "pos" : Math.round(wi.change) < 0 ? "neg" : undefined} />
              <Stat label="Profit / loss" value={formatINR(wi.profitLoss, { signed: true })} sub={wi.profitLossPct != null ? formatPct(wi.profitLossPct, { signed: true }) : undefined} tone={Math.round(wi.profitLoss) > 0 ? "pos" : Math.round(wi.profitLoss) < 0 ? "neg" : undefined} />
              <Stat label="Paid" value={formatINR(paid)} />
            </div>
            {be !== null && (
              <p className="text-sm text-muted" data-testid="breakeven">
                {be <= 0
                  ? `You are already above what you paid. ${name[0].toUpperCase() + name.slice(1)} could fall ${formatPct(-be, { decimals: 1, signed: false })} before you'd be at a loss.`
                  : `${name[0].toUpperCase() + name.slice(1)} needs to rise ${formatPct(be, { decimals: 1, signed: false })} for everything you hold to be worth what you paid.`}
                {twelve && be > 0 && (be <= twelve.hiPct ? " That is inside the 12-month range." : " That is above the 12-month range.")}
              </p>
            )}
            <p className="text-xs text-muted">Uses your latest saved rates as the starting point. Market value, before any sale deduction.</p>
          </div>
        )}
      </Card>
    </div>
  );
}

function Stat({ label, value, sub, tone, testid }: { label: string; value: string; sub?: string; tone?: "pos" | "neg"; testid?: string }) {
  return (
    <div className="rounded-xl bg-surface-2 px-3 py-2">
      <div className="text-xs text-muted">{label}</div>
      <div className={cx("num font-semibold", tone === "pos" && "text-pos", tone === "neg" && "text-neg")} data-testid={testid}>{value}</div>
      {sub && <div className={cx("num text-xs", tone === "pos" && "text-pos", tone === "neg" && "text-neg")}>{sub}</div>}
    </div>
  );
}

function FanChart({ points, ranges, today, name }: { points: Point[]; ranges: OutlookRange[]; today: string; name: string }) {
  const data = useMemo(() => {
    const p0 = points[points.length - 1].v;
    const hist = downsample(points.filter((p) => p.date >= addDays(today, -365)), 180).map((p) => ({ t: Date.parse(p.date), price: p.v as number | undefined, mid: undefined as number | undefined, band: undefined as [number, number] | undefined }));
    const future = ranges.map((r) => ({
      t: Date.parse(addDays(today, CALENDAR_DAYS[r.horizon])), price: undefined,
      mid: p0 * (1 + r.midPct / 100), band: [p0 * (1 + r.loPct / 100), p0 * (1 + r.hiPct / 100)] as [number, number],
    }));
    const lastHist = hist[hist.length - 1];
    lastHist.mid = p0; lastHist.band = [p0, p0]; lastHist.price = p0;
    return [...hist, ...future];
  }, [points, ranges, today]);
  const r12 = ranges[2];

  return (
    <Card>
      <SectionTitle title="The range ahead" hint="Last 12 months of prices, then the range for the next 12." />
      <div className="h-64" data-testid="fan-chart">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={monthTick} {...axis} />
            <YAxis tickFormatter={rupeeTick} width={48} domain={["auto", "auto"]} {...axis} />
            <Tooltip
              contentStyle={tooltipStyle}
              labelFormatter={(t) => formatDate(new Date(Number(t)).toISOString().slice(0, 10))}
              formatter={(v, n) => {
                const label = n === "band" ? "Range" : n === "mid" ? "Middle" : "Price";
                return [Array.isArray(v) ? `${formatINR(Number(v[0]))} – ${formatINR(Number(v[1]))}` : formatINR(Number(v)), label];
              }}
            />
            <ReferenceLine x={Date.parse(today)} stroke="var(--muted)" strokeDasharray="3 3" />
            <Area dataKey="band" stroke="none" fill="var(--series-1)" fillOpacity={0.15} connectNulls isAnimationActive={false} />
            <Line dataKey="price" stroke="var(--series-1)" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
            <Line dataKey="mid" stroke="var(--series-1)" strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3 }} connectNulls isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[var(--series-1)]" />Price</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 border-t-2 border-dashed border-[var(--series-1)]" />Middle</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-4 rounded-sm bg-[var(--series-1)] opacity-20" />Range</span>
      </div>
      <p className="mt-2 text-sm">
        In 12 months {name} would likely be between {formatINR(points[points.length - 1].v * (1 + r12.loPct / 100))} and {formatINR(points[points.length - 1].v * (1 + r12.hiPct / 100))} a gram; the cone widens because the further out you look, the less anyone knows.
      </p>
    </Card>
  );
}

function AccuracyChart({ range, name }: { range: OutlookRange; name: string }) {
  const bt = range.backtest;
  const rangeScore = bt.scores.find((s) => s.model === bt.rangeModel)!;
  const adj = ADJ[range.horizon];
  const data = useMemo(
    () => downsample(bt.samples, 300).map((s) => ({
      t: Date.parse(s.origin),
      actual: (s.actual / s.start - 1) * 100,
      band: [(s.lo / s.start - 1) * 100, (s.hi / s.start - 1) * 100] as [number, number],
    })),
    [bt.samples],
  );
  if (!data.length) return null;
  const cov = rangeScore.coverage * 100;
  return (
    <div className="mt-4">
      <div className="h-56" data-testid="accuracy-chart">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={(t) => String(new Date(t).getUTCFullYear())} {...axis} />
            <YAxis tickFormatter={pctTick} width={44} {...axis} />
            <ReferenceLine y={0} stroke="var(--muted)" />
            <Tooltip
              contentStyle={tooltipStyle}
              labelFormatter={(t) => `Range drawn on ${formatDate(new Date(Number(t)).toISOString().slice(0, 10))}`}
              formatter={(v, n) => [Array.isArray(v) ? `${formatPct(Number(v[0]))} to ${formatPct(Number(v[1]))}` : formatPct(Number(v)), n === "band" ? "Range" : "What happened"]}
            />
            <Area dataKey="band" stroke="none" fill="var(--series-1)" fillOpacity={0.25} isAnimationActive={false} />
            <Line dataKey="actual" stroke="var(--series-2)" strokeWidth={1.5} dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span className="h-3 w-4 rounded-sm bg-[var(--series-1)] opacity-30" />{adj} range, drawn at the time</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[var(--series-2)]" />How much {name} actually moved over the next {range.label}</span>
      </div>
      <p className="mt-2 text-sm" data-testid="accuracy-sentence">
        Since {new Date(data[0].t).getUTCFullYear()}, the real move landed inside the {adj} range {formatNumberIN(cov, 0)}% of the time (aim: 80%); wherever the orange line leaves the blue band, the range was wrong.
        {cov < 75 && " The ranges have been a little too narrow, so real outcomes can be wider than shown."}
      </p>
    </div>
  );
}

function ModelTable({ range, models }: { range: OutlookRange; models: ReturnType<typeof allModelsToday> }) {
  const bt = range.backtest;
  const anyBeats = bt.scores.some((s) => s.beatsFlat);
  return (
    <div className="mt-5">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm" data-testid="model-table">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="py-2 pr-3 font-medium">Model</th>
              <th className="py-2 pr-3 font-medium">Range today</th>
              <th className="py-2 pr-3 text-right font-medium">Average miss</th>
              <th className="py-2 pr-3 font-medium">vs “stays the same”</th>
              <th className="py-2 text-right font-medium">Inside range</th>
            </tr>
          </thead>
          <tbody>
            {MODELS.map((mdl) => {
              const s = bt.scores.find((x) => x.model === mdl.key)!;
              const today = models[mdl.key];
              return (
                <tr key={mdl.key} className="border-b border-line/60 align-top">
                  <td className="py-2 pr-3">
                    <div className="font-medium">
                      {mdl.name}
                      {range.midModel === mdl.key && <span className="ml-1.5"><Badge tone="gold">middle</Badge></span>}
                      {range.rangeModel === mdl.key && <span className="ml-1"><Badge>range</Badge></span>}
                    </div>
                    <div className="text-xs text-muted">{mdl.about}</div>
                  </td>
                  <td className="num py-2 pr-3 whitespace-nowrap">
                    {today ? `${formatPct(today.loPct, { signed: true, decimals: 0 })} to ${formatPct(today.hiPct, { signed: true, decimals: 0 })}` : "—"}
                  </td>
                  <td className="num py-2 pr-3 text-right">{s.n ? formatPct(s.avgMissPct, { decimals: 1, signed: false }) : "—"}</td>
                  <td className="py-2 pr-3">
                    {mdl.key === "flat" ? <span className="text-muted">baseline</span>
                      : s.beatsFlat ? <span className="text-pos">Better, {formatNumberIN(s.skillVsFlat * 100, 0)}% smaller misses</span>
                        : <span className="text-neg">Worse, {formatNumberIN(-s.skillVsFlat * 100, 0)}% bigger misses</span>}
                  </td>
                  <td className="num py-2 text-right">{s.n ? `${formatNumberIN(s.coverage * 100, 0)}%` : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm" data-testid="verdict">
        {anyBeats
          ? `Over ${range.label}, “${modelName(range.midModel)}” guessed the middle better than “price stays the same” across ${bt.scores[0].n} past tests, but even the best model usually missed by about ${formatPct(bt.scores.find((x) => x.model === range.midModel)!.avgMissPct, { decimals: 0, signed: false })}.`
          : `Over ${range.label}, no model beat “price stays the same” across ${bt.scores[0].n} past tests, so we don't pretend to know the direction.`}
      </p>
    </div>
  );
}
