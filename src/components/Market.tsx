"use client";

import { useMemo, useState } from "react";
import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { latestRate } from "@/lib/calc";
import { formatDate, formatINR, formatNumberIN, formatPct, timeAgo } from "@/lib/format";
import { addDays, intlDailyChange, intlForPurity, retailEstimate, type MarketDay } from "@/lib/market";
import { refreshMarket } from "@/lib/marketSync";
import { METAL_LABEL, purityInfo } from "@/lib/purity";
import type { Metal, Purity, RateEntry } from "@/lib/types";
import { useApp } from "./AppProvider";
import { Badge, Segmented, cx } from "./ui";

/** True when the market data is older than 3 days (weekends and holidays aside) or the last sync failed. */
export function useMarketStatus() {
  const { market, settings, now } = useApp();
  const latest = market.length ? market[market.length - 1] : null;
  const ageDays = latest ? Math.floor((now.getTime() - Date.parse(`${latest.date}T00:00:00Z`)) / 86400000) : null;
  return {
    latest,
    error: settings.marketLastError,
    lastSuccess: settings.marketLastSuccessAt,
    old: ageDays !== null && ageDays > 4,
  };
}

export function MarketStatusLine() {
  const { db, now } = useApp();
  const st = useMarketStatus();
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
      <Badge tone="neutral">International · {st.latest?.source ?? "Frankfurter"}</Badge>
      {(st.old || st.error) && <Badge tone="warn">OLD</Badge>}
      {st.latest ? <span>Data for {formatDate(st.latest.date)}</span> : <span>No data yet</span>}
      {st.lastSuccess && <span>· checked {timeAgo(st.lastSuccess, now)}</span>}
      <button
        type="button"
        disabled={busy}
        onClick={async () => { setBusy(true); await refreshMarket(db, { force: true }); setBusy(false); }}
        className="ml-1 rounded px-1.5 py-0.5 font-medium text-gold hover:bg-surface-2 disabled:opacity-50"
      >
        {busy ? "Refreshing…" : "Refresh"}
      </button>
      {st.error && <span className="basis-full text-warn">Couldn&apos;t update: {st.error} Showing the last saved prices.</span>}
    </div>
  );
}

/** International reference prices. Clearly NOT the Indian retail rate. */
export function IntlCard() {
  const { market } = useApp();
  const gold = intlDailyChange(market, "gold");
  const silver = intlDailyChange(market, "silver");
  const last = market.length ? market[market.length - 1] : null;
  return (
    <div className="rounded-xl border border-dashed border-line p-3">
      <p className="text-sm font-medium">International price in rupees</p>
      <p className="mt-0.5 text-xs text-muted">Global spot price × USD/INR. It leaves out import duty, GST and local premium, so it is lower than what Indian jewellers charge. Not a retail rate.</p>
      {!gold && !silver ? (
        <p className="mt-2 text-sm text-muted">Loading international prices…</p>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {gold && <Tile label="Gold, pure" value={`${formatINR(gold.perGram)}/g`} change={gold} />}
          {silver && <Tile label="Silver, pure" value={`${formatINR(silver.perGram, { decimals: 2 })}/g`} change={silver} />}
          {last?.xauUsd && <Tile label="Gold in USD" value={`$${formatNumberIN(last.xauUsd, 0)}/oz`} />}
          {last?.usdInr && <Tile label="USD/INR" value={`₹${last.usdInr.toFixed(2)}`} />}
        </div>
      )}
      <div className="mt-3"><MarketStatusLine /></div>
    </div>
  );
}

function Tile({ label, value, change }: { label: string; value: string; change?: { change: number | null; changePct: number | null } }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted">{label}</p>
      <p className="num truncate font-semibold">{value}</p>
      {change && (change.changePct === null ? <p className="text-xs text-muted">—</p> : <p className={cx("num text-xs", change.changePct > 0 ? "text-pos" : change.changePct < 0 ? "text-neg" : "text-muted")}>{formatPct(change.changePct, { decimals: 2 })}</p>)}
    </div>
  );
}

/** "ESTIMATE" line under a retail rate: your last rate moved with the international price. */
export function EstimateLine({ rate }: { rate: RateEntry }) {
  const { market, settings } = useApp();
  if (settings.showEstimates === false) return null;
  const e = retailEstimate(rate, market);
  if (!e) return null;
  return (
    <div className="mt-2 space-y-0.5 text-xs text-muted">
      {e.movePct !== 0 && (
        <p>
          <Badge tone="warn">ESTIMATE</Badge>{" "}
          <span className="num font-medium text-ink">≈ {formatINR(e.estimate)}/g</span> today: your rate moved {formatPct(e.movePct, { decimals: 2 })} with the international price since {formatDate(rate.date)}.
        </p>
      )}
      <p>Indian premium over the international price: <span className="num text-ink">{formatPct(e.premiumPct, { signed: false })}</span> (duty, GST, local premium)</p>
    </div>
  );
}

/** Multiplier from saved retail rate to today's estimate, per metal+purity. null = no estimate. */
export function useEstimateFactor() {
  const { market, rates, settings } = useApp();
  return (metal: Metal, purity: Purity): number | null => {
    if (settings.showEstimates === false) return null;
    const r = latestRate(rates, metal, purity);
    if (!r) return null;
    const e = retailEstimate(r, market);
    return e && e.movePct !== 0 ? e.estimate / r.pricePerGram : null;
  };
}

// ---------- History chart ----------

export const RANGES = [
  { key: "1M", days: 31 }, { key: "6M", days: 183 }, { key: "1Y", days: 366 },
  { key: "5Y", days: 1827 }, { key: "10Y", days: 3653 }, { key: "All", days: 100000 },
] as const;
export type RangeKey = (typeof RANGES)[number]["key"];

const CHOICES: { value: string; metal: Metal; purity: Purity; label: string }[] = [
  { value: "gold-24K", metal: "gold", purity: "24K", label: "Gold 24K" },
  { value: "gold-22K", metal: "gold", purity: "22K", label: "Gold 22K" },
  { value: "silver-999", metal: "silver", purity: "999", label: "Silver 999" },
];

/** Keeps at most ~maxPoints by taking the last day of each bucket. */
export function downsample<T>(rows: T[], maxPoints = 500): T[] {
  if (rows.length <= maxPoints) return rows;
  const step = Math.ceil(rows.length / maxPoints);
  const out: T[] = [];
  for (let i = step - 1; i < rows.length; i += step) out.push(rows[i]);
  if (out[out.length - 1] !== rows[rows.length - 1]) out.push(rows[rows.length - 1]);
  return out;
}

interface Point { date: string; t: number; intl: number | null; retail: number | null }

export function PriceHistoryChart() {
  const { market, rates, today, settings } = useApp();
  const [range, setRange] = useState<RangeKey>("1Y");
  const [choice, setChoice] = useState("gold-24K");
  const c = CHOICES.find((x) => x.value === choice)!;

  const { points, first, last, coverageFrom } = useMemo(() => {
    const from = addDays(today, -RANGES.find((r) => r.key === range)!.days);
    const intl = downsample(market.filter((d) => d.date >= from).map((d: MarketDay) => ({ date: d.date, v: intlForPurity(d, c.metal, c.purity) })).filter((x) => x.v !== null));
    const retail = rates.filter((r) => r.metal === c.metal && r.purity === c.purity && r.date >= from);
    const byDate = new Map<string, Point>();
    for (const x of intl) byDate.set(x.date, { date: x.date, t: Date.parse(x.date), intl: x.v, retail: null });
    for (const r of retail) {
      const p = byDate.get(r.date) ?? { date: r.date, t: Date.parse(r.date), intl: null, retail: null };
      p.retail = r.pricePerGram;
      byDate.set(r.date, p);
    }
    const points = [...byDate.values()].sort((a, b) => a.t - b.t);
    const withIntl = points.filter((p) => p.intl !== null);
    return { points, first: withIntl[0], last: withIntl[withIntl.length - 1], coverageFrom: market[0]?.date };
  }, [market, rates, today, range, c]);

  const changePct = first && last && first !== last ? ((last.intl! - first.intl!) / first.intl!) * 100 : null;
  const longRange = range === "5Y" || range === "10Y" || range === "All";
  const tickFmt = (t: number) => new Intl.DateTimeFormat("en-IN", longRange ? { year: "numeric" } : { day: "numeric", month: "short" }).format(new Date(t));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented value={choice} onChange={setChoice} options={CHOICES.map((x) => ({ value: x.value, label: x.label }))} />
        <Segmented value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r.key, label: r.key }))} />
      </div>
      <p className="mt-3 text-sm text-muted">
        The blue line is the international {METAL_LABEL[c.metal].toLowerCase()} price in rupees for {purityInfo(c.purity).label}, without duty or GST. Orange dots are retail rates you saved, and the gap between them is the Indian premium.
        {changePct !== null && <> Over this period the international price moved <span className={cx("num font-medium", changePct >= 0 ? "text-pos" : "text-neg")}>{formatPct(changePct)}</span>.</>}
      </p>
      <div className="mt-3 h-64 w-full sm:h-80" role="img" aria-label={`Price history chart for ${c.label}, ${range}`}>
        {points.length < 2 ? (
          <div className="grid h-full place-items-center rounded-xl bg-surface-2 text-sm text-muted">Not enough data yet for this range.</div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={tickFmt} stroke="var(--muted)" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={40} />
              <YAxis stroke="var(--muted)" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={56} domain={["auto", "auto"]} tickFormatter={(v: number) => (v >= 1000 ? `₹${formatNumberIN(v / 1000, v >= 10000 ? 0 : 1)}k` : `₹${formatNumberIN(v, 0)}`)} />
              <Tooltip
                cursor={{ stroke: "var(--muted)", strokeDasharray: "3 3" }}
                contentStyle={{ background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 12, fontSize: 12, color: "var(--ink)" }}
                labelFormatter={(t) => formatDate(new Date(Number(t)).toISOString().slice(0, 10))}
                formatter={(v, name) => [formatINR(Number(v), { decimals: c.metal === "silver" ? 2 : 0 }) + "/g", name === "intl" ? "International" : "Your retail rate"]}
              />
              <Line dataKey="intl" name="intl" stroke="var(--series-1)" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
              <Scatter dataKey="retail" name="retail" fill="var(--series-2)" stroke="var(--surface)" strokeWidth={2} shape="circle" isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-series-1" /> International (no duty/GST)</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-series-2" /> Your retail rate</span>
        {coverageFrom && <span className="ml-auto">History from {formatDate(coverageFrom)}{!settings.marketHistoryComplete && " (still loading older years…)"}</span>}
      </div>
    </div>
  );
}

