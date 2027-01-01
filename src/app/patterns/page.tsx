"use client";

import { useMemo, useState } from "react";
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { useApp } from "@/components/AppProvider";
import { MarketStatusLine, RANGES, downsample, type RangeKey } from "@/components/Market";
import { MarketTabs } from "@/components/MarketTabs";
import { Card, SectionTitle, Segmented, cx } from "@/components/ui";
import { formatDate, formatINR, formatNumberIN, formatPct } from "@/lib/format";
import { addDays } from "@/lib/market";
import {
  cagr, currentDrawdown, drawdowns, indexed, monthlySpread, movingAverage, priceSeries, rollingVolatility, seasonality,
  yearlyDrivers, yearlyReturns, type Point,
} from "@/lib/patterns";
import type { Metal } from "@/lib/types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const tooltipStyle = { background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 12, fontSize: 12, color: "var(--ink)" };
const axis = { stroke: "var(--muted)", tick: { fontSize: 11 }, tickLine: false, axisLine: false } as const;
const rupeeTick = (v: number) => (v >= 1000 ? `₹${formatNumberIN(v / 1000, v >= 10000 ? 0 : 1)}k` : `₹${formatNumberIN(v, 0)}`);
const pctTick = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v)}%`;
const duration = (days: number) => (days < 60 ? `${days} days` : days < 730 ? `${Math.round(days / 30.4)} months` : `${(days / 365.25).toFixed(1)} years`);

export default function PatternsPage() {
  const { market, today, settings } = useApp();
  const [metal, setMetal] = useState<Metal>("gold");
  const name = metal === "gold" ? "gold" : "silver";

  const data = useMemo(() => {
    const inr = priceSeries(market, metal, "inr");
    const years = yearlyReturns(inr, today);
    const full = years.filter((y) => !y.partial);
    const season = seasonality(inr);
    const spread = monthlySpread(inr);
    const falls = drawdowns(inr, metal === "gold" ? 10 : 15);
    const vol = rollingVolatility(inr, 252);
    const drivers = yearlyDrivers(market, metal, today);
    const tenYearsAgo = addDays(today, -3653);
    return {
      inr, years, full, season, spread, falls, vol, drivers,
      cagrAll: cagr(inr),
      cagr10: cagr(inr.filter((p) => p.date >= tenYearsAgo)),
      fromHigh: currentDrawdown(inr),
      volAvg: vol.length ? vol.reduce((s, x) => s + x.vol, 0) / vol.length : null,
    };
  }, [market, metal, today]);

  if (data.inr.length < 300) {
    return (
      <div className="space-y-5">
        <MarketTabs />
        <Card className="py-10 text-center">
          <p className="font-medium">Loading price history…</p>
          <p className="mt-1 text-sm text-muted">Patterns need a few years of prices. History since 1991 is downloading in the background.</p>
          <div className="mt-4 flex justify-center"><MarketStatusLine /></div>
        </Card>
      </div>
    );
  }

  const first = data.inr[0];
  const last = data.inr[data.inr.length - 1];
  const upYears = data.full.filter((y) => y.pct > 0).length;
  const best = [...data.full].sort((a, b) => b.pct - a.pct)[0];
  const worst = [...data.full].sort((a, b) => a.pct - b.pct)[0];
  const curVol = data.vol.length ? data.vol[data.vol.length - 1].vol : null;

  return (
    <div className="space-y-5">
      <MarketTabs />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Patterns</h1>
          <p className="text-sm text-muted">What {name} has done since {first.date.slice(0, 4)}, in rupees per gram.</p>
        </div>
        <Segmented value={metal} onChange={setMetal} options={[{ value: "gold", label: "Gold" }, { value: "silver", label: "Silver" }]} />
      </div>

      <p className="rounded-xl border border-dashed border-line px-4 py-3 text-sm text-muted">
        These use the <strong className="text-ink">international price converted to rupees</strong> (Frankfurter). Indian retail prices follow it closely, but also carry import duty and GST, and changes to those (like duty cuts) aren&apos;t in this data. The past doesn&apos;t tell you what happens next.
      </p>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={`Yearly growth since ${first.date.slice(0, 4)}`} value={data.cagrAll !== null ? `${formatPct(data.cagrAll)}/yr` : "—"} />
        <Stat label="Yearly growth, last 10 years" value={data.cagr10 !== null ? `${formatPct(data.cagr10)}/yr` : "—"} />
        <Stat label="From all-time high" value={data.fromHigh ? (data.fromHigh.pct > -0.5 ? "At a high" : formatPct(data.fromHigh.pct)) : "—"} sub={data.fromHigh && data.fromHigh.pct <= -0.5 ? `High ${formatDate(data.fromHigh.peak.date)}` : undefined} />
        <Stat label="Price swings (1 yr)" value={curVol !== null ? `${curVol.toFixed(0)}%` : "—"} sub={data.volAvg ? `usual ${data.volAvg.toFixed(0)}%` : undefined} />
      </div>

      <TrendCard inr={data.inr} name={name} />

      <Card>
        <SectionTitle title="Yearly returns" />
        <p className="mb-3 text-sm text-muted">
          {cap(name)} rose in {upYears} of {data.full.length} full years. The best year was {best.year} ({formatPct(best.pct)}) and the worst was {worst.year} ({formatPct(worst.pct)}). Faded bars are part-years.
        </p>
        <div className="h-64 w-full sm:h-72" role="img" aria-label="Bar chart of yearly returns">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.years} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="year" {...axis} minTickGap={16} />
              <YAxis {...axis} width={44} tickFormatter={pctTick} />
              <ReferenceLine y={0} stroke="var(--muted)" />
              <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--surface-2)" }} formatter={(v, _n, item) => [`${formatPct(Number(v))}${(item?.payload as { partial?: boolean })?.partial ? " (part-year)" : ""}`, "Return"]} />
              <Bar dataKey="pct" radius={[3, 3, 3, 3]} isAnimationActive={false}>
                {data.years.map((y) => <Cell key={y.year} fill={y.pct >= 0 ? "var(--series-1)" : "var(--down)"} fillOpacity={y.partial ? 0.4 : 1} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <Key items={[["var(--series-1)", "Rose"], ["var(--down)", "Fell"]]} />
      </Card>

      <SeasonCard season={data.season} spread={data.spread} name={name} />

      <Card>
        <SectionTitle title="Biggest falls and recovery time" />
        <p className="mb-3 text-sm text-muted">
          {data.falls.length
            ? <>The deepest fall was {formatPct(data.falls[0].depthPct)} from {formatDate(data.falls[0].peakDate)}{data.falls[0].daysToRecover !== null ? <>, and it took {duration(data.falls[0].daysToRecover)} to get back to that high</> : ", and it hasn't recovered yet"}. Falls like this have happened before, and recovery can take years.</>
            : "No big falls in this period."}
        </p>
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-4 py-2 sm:px-2">Peak</th><th className="px-2">Low</th><th className="px-2 text-right">Fall</th><th className="px-2 text-right">Fall lasted</th><th className="px-2 text-right">Back to peak</th></tr>
            </thead>
            <tbody>
              {data.falls.slice(0, 8).map((f) => (
                <tr key={f.peakDate} className="border-t border-line">
                  <td className="whitespace-nowrap px-4 py-2 sm:px-2">{formatDate(f.peakDate)}<span className="block text-xs text-muted">{formatINR(f.peak, { decimals: metal === "silver" ? 2 : 0 })}/g</span></td>
                  <td className="whitespace-nowrap px-2 py-2">{formatDate(f.troughDate)}<span className="block text-xs text-muted">{formatINR(f.trough, { decimals: metal === "silver" ? 2 : 0 })}/g</span></td>
                  <td className="num px-2 py-2 text-right font-medium text-neg">{formatPct(f.depthPct)}</td>
                  <td className="num px-2 py-2 text-right">{duration(f.daysToTrough)}</td>
                  <td className="num px-2 py-2 text-right">{f.daysToRecover !== null ? duration(f.daysToRecover) : <span className="text-warn">not yet</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <SectionTitle title="How much the price swings" />
        <p className="mb-3 text-sm text-muted">
          Volatility is the typical size of price swings over the past year, as a yearly %.{curVol !== null && data.volAvg !== null && <> It is {curVol.toFixed(0)}% now against a long-run average of {data.volAvg.toFixed(0)}%, so {name} is {curVol > data.volAvg * 1.15 ? "jumpier than usual" : curVol < data.volAvg * 0.85 ? "calmer than usual" : "about as jumpy as usual"}.</>}
        </p>
        <div className="h-56 w-full" role="img" aria-label="Line chart of one-year volatility">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={downsample(data.vol, 500).map((x) => ({ t: Date.parse(x.date), vol: x.vol }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={(t: number) => String(new Date(t).getFullYear())} {...axis} minTickGap={40} />
              <YAxis {...axis} width={40} tickFormatter={(v: number) => `${Math.round(v)}%`} />
              {data.volAvg !== null && <ReferenceLine y={data.volAvg} stroke="var(--muted)" strokeDasharray="4 4" label={{ value: "average", position: "insideTopLeft", fill: "var(--muted)", fontSize: 11 }} />}
              <Tooltip contentStyle={tooltipStyle} labelFormatter={(t) => formatDate(new Date(Number(t)).toISOString().slice(0, 10))} formatter={(v) => [`${Number(v).toFixed(1)}%`, "1-year volatility"]} />
              <Line dataKey="vol" stroke="var(--series-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <DriversCard metal={metal} name={name} drivers={data.drivers} />

      <div className="text-xs text-muted">
        <MarketStatusLine />
        <p className="mt-1">History {formatDate(first.date)} to {formatDate(last.date)} · {formatNumberIN(data.inr.length)} trading days{!settings.marketHistoryComplete && " · older years still loading"}</p>
      </div>
    </div>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="p-3 sm:p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="num mt-1 text-xl font-semibold">{value}</p>
      {sub && <p className="text-xs text-muted">{sub}</p>}
    </Card>
  );
}

function Key({ items }: { items: [string, string][] }) {
  return (
    <div className="mt-2 flex flex-wrap gap-4 text-xs text-muted">
      {items.map(([c, l]) => <span key={l} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{l}</span>)}
    </div>
  );
}

function TrendCard({ inr, name }: { inr: Point[]; name: string }) {
  const { today } = useApp();
  const [range, setRange] = useState<RangeKey>("5Y");
  const { rows, sentence } = useMemo(() => {
    const ma50 = movingAverage(inr, 50), ma200 = movingAverage(inr, 200);
    const from = addDays(today, -RANGES.find((r) => r.key === range)!.days);
    const all = inr.map((p, i) => ({ t: Date.parse(p.date), date: p.date, price: p.v, ma50: ma50[i], ma200: ma200[i] })).filter((r) => r.date >= from);
    const lastRow = all[all.length - 1];
    let sentence = "";
    if (lastRow?.ma200) {
      const gap = ((lastRow.price - lastRow.ma200) / lastRow.ma200) * 100;
      sentence = `The price is ${formatPct(Math.abs(gap), { signed: false })} ${gap >= 0 ? "above" : "below"} its 200-day average, so the longer trend is ${gap >= 0 ? "up" : "down"}. A price well above its averages has often cooled off later, but not always.`;
    }
    return { rows: downsample(all, 600), sentence };
  }, [inr, range, today]);
  const long = range === "5Y" || range === "10Y" || range === "All";
  return (
    <Card>
      <SectionTitle title="Trend and moving averages" />
      <div className="mb-3 overflow-x-auto"><Segmented value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r.key, label: r.key }))} /></div>
      <p className="mb-3 text-sm text-muted">The blue line is {name}&apos;s price; the 50-day (orange) and 200-day (aqua) averages smooth out daily noise to show the trend. {sentence}</p>
      <div className="h-64 w-full sm:h-80" role="img" aria-label="Price with 50 and 200 day moving averages">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={(t: number) => new Intl.DateTimeFormat("en-IN", long ? { year: "numeric" } : { day: "numeric", month: "short" }).format(new Date(t))} {...axis} minTickGap={40} />
            <YAxis {...axis} width={56} domain={["auto", "auto"]} tickFormatter={rupeeTick} />
            <Tooltip contentStyle={tooltipStyle} labelFormatter={(t) => formatDate(new Date(Number(t)).toISOString().slice(0, 10))} formatter={(v, n) => [`${formatINR(Number(v), { decimals: name === "silver" ? 2 : 0 })}/g`, n === "price" ? "Price" : n === "ma50" ? "50-day avg" : "200-day avg"]} />
            <Line dataKey="price" stroke="var(--series-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line dataKey="ma50" stroke="var(--series-2)" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
            <Line dataKey="ma200" stroke="var(--series-3)" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <Key items={[["var(--series-1)", "Price"], ["var(--series-2)", "50-day average"], ["var(--series-3)", "200-day average"]]} />
    </Card>
  );
}

function SeasonCard({ season, spread, name }: { season: ReturnType<typeof seasonality>; spread: number; name: string }) {
  const rows = season.map((s) => ({ ...s, label: MONTHS[s.month - 1] }));
  const best = [...season].sort((a, b) => b.avg - a.avg)[0];
  const worst = [...season].sort((a, b) => a.avg - b.avg)[0];
  return (
    <Card>
      <SectionTitle title="Month-by-month seasonality" />
      <p className="mb-3 text-sm text-muted">
        On average {MONTHS[best.month - 1]} has been the strongest month ({formatPct(best.avg)}, up in {Math.round(best.upShare * 100)}% of years) and {MONTHS[worst.month - 1]} the weakest ({formatPct(worst.avg)}). But a typical month swings about ±{spread.toFixed(1)}%, far more than these averages, so the month alone is not a reliable signal to buy or sell {name}.
      </p>
      <div className="h-56 w-full" role="img" aria-label="Average return by calendar month">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="label" {...axis} interval={0} tick={{ fontSize: 10 }} />
            <YAxis {...axis} width={44} tickFormatter={(v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`} />
            <ReferenceLine y={0} stroke="var(--muted)" />
            <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--surface-2)" }} formatter={(v, _n, item) => {
              const s = item?.payload as { upShare: number; n: number; median: number };
              return [`${formatPct(Number(v), { decimals: 2 })} avg · median ${formatPct(s.median, { decimals: 2 })} · up in ${Math.round(s.upShare * 100)}% of ${s.n} years`, "Return"];
            }} />
            <Bar dataKey="avg" radius={[3, 3, 3, 3]} isAnimationActive={false}>
              {rows.map((r) => <Cell key={r.month} fill={r.avg >= 0 ? "var(--series-1)" : "var(--down)"} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Key items={[["var(--series-1)", "Rose on average"], ["var(--down)", "Fell on average"]]} />
    </Card>
  );
}

function DriversCard({ metal, name, drivers }: { metal: Metal; name: string; drivers: ReturnType<typeof yearlyDrivers> }) {
  const { market, today } = useApp();
  const [range, setRange] = useState<RangeKey>("10Y");
  const [showAll, setShowAll] = useState(false);
  const rows = useMemo(() => {
    const from = addDays(today, -RANGES.find((r) => r.key === range)!.days);
    return downsample(indexed({
      inr: priceSeries(market, metal, "inr"),
      usd: priceSeries(market, metal, "usd"),
      fx: priceSeries(market, metal, "fx"),
    }, from), 600).map((r) => ({ ...r, t: Date.parse(r.date as string) }));
  }, [market, metal, range, today]);
  const lastRow = rows[rows.length - 1] as unknown as { inr: number; usd: number; fx: number } | undefined;
  const full = drivers.filter((d) => !d.partial);
  const counts = { metal: 0, rupee: 0, both: 0, offset: 0 };
  for (const d of full) counts[d.driver]++;
  const list = [...drivers].reverse();
  const long = range === "5Y" || range === "10Y" || range === "All";

  return (
    <Card>
      <SectionTitle title={`${cap(name)} in dollars vs the rupee`} />
      <div className="mb-3 overflow-x-auto"><Segmented value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r.key, label: r.key }))} /></div>
      <p className="mb-3 text-sm text-muted">
        All three lines start at 100, so you can compare them on one scale.
        {lastRow && <> Over this period {name} in dollars went to {lastRow.usd.toFixed(0)} and the dollar in rupees to {lastRow.fx.toFixed(0)}, which together took {name} in rupees to {lastRow.inr.toFixed(0)}.</>}
        {" "}A weaker rupee raises the rupee price even when the global price is flat.
      </p>
      <div className="h-64 w-full sm:h-72" role="img" aria-label="Indexed chart of price in rupees, price in dollars, and USD/INR">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={(t: number) => new Intl.DateTimeFormat("en-IN", long ? { year: "numeric" } : { day: "numeric", month: "short" }).format(new Date(t))} {...axis} minTickGap={40} />
            <YAxis {...axis} width={40} domain={["auto", "auto"]} />
            <ReferenceLine y={100} stroke="var(--muted)" strokeDasharray="4 4" />
            <Tooltip contentStyle={tooltipStyle} labelFormatter={(t) => formatDate(new Date(Number(t)).toISOString().slice(0, 10))} formatter={(v, n) => [Number(v).toFixed(1), n === "inr" ? `${cap(name)} in ₹` : n === "usd" ? `${cap(name)} in $` : "USD/INR"]} />
            <Legend wrapperStyle={{ display: "none" }} />
            <Line dataKey="inr" stroke="var(--series-1)" strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line dataKey="usd" stroke="var(--series-2)" strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line dataKey="fx" stroke="var(--series-3)" strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <Key items={[["var(--series-1)", `${cap(name)} in rupees`], ["var(--series-2)", `${cap(name)} in dollars`], ["var(--series-3)", "USD/INR (up = weaker rupee)"]]} />

      <h3 className="mt-6 text-sm font-semibold">What drove each year</h3>
      <p className="mt-1 text-sm text-muted">
        Across {full.length} full years, the global {name} price was the main driver in {counts.metal}, the rupee in {counts.rupee}, both in {counts.both}, and in {counts.offset} years they pulled in opposite directions.
      </p>
      <ul className="mt-3 divide-y divide-line">
        {(showAll ? list : list.slice(0, 8)).map((d) => (
          <li key={d.year} className="grid grid-cols-[3.5rem_1fr] gap-3 py-2.5 text-sm">
            <span className="font-semibold">{d.year}{d.partial && <span className="block text-[11px] font-normal text-muted">part-year</span>}</span>
            <div>
              <div className="num flex flex-wrap gap-x-4 text-xs text-muted">
                <span>$ price <span className={cx("font-medium", d.usd >= 0 ? "text-series-1" : "text-down")}>{formatPct(d.usd)}</span></span>
                <span>USD/INR <span className="font-medium text-ink">{formatPct(d.fx)}</span></span>
                <span>₹ price <span className={cx("font-semibold", d.inr >= 0 ? "text-series-1" : "text-down")}>{formatPct(d.inr)}</span></span>
              </div>
              <p className="mt-0.5 text-muted">{d.sentence}</p>
            </div>
          </li>
        ))}
      </ul>
      {list.length > 8 && <button type="button" className="mt-2 text-sm font-medium text-gold" onClick={() => setShowAll((s) => !s)}>{showAll ? "Show fewer" : `Show all ${list.length} years`}</button>}
    </Card>
  );
}
