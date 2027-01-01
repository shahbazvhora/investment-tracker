"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { HoldingForm, type HoldingDraft } from "@/components/HoldingForm";
import { RateStatus } from "@/components/RateStatus";
import { Badge, Button, Card, Change, Modal, SampleBanner, cx } from "@/components/ui";
import { summarize, type HoldingValuation } from "@/lib/calc";
import { newId } from "@/lib/db";
import { formatDate, formatGrams, formatINR, formatPct } from "@/lib/format";
import { METAL_LABEL, purityInfo } from "@/lib/purity";
import type { Holding } from "@/lib/types";

export default function HoldingsPage() {
  return (
    <Suspense>
      <Holdings />
    </Suspense>
  );
}

function Holdings() {
  const { db, profile, holdings, rates } = useApp();
  const params = useSearchParams();
  const router = useRouter();
  // Home links here with ?add=1 to open the form straight away.
  const [editing, setEditing] = useState<Holding | "new" | null>(() => (params.get("add") === "1" ? "new" : null));
  useEffect(() => {
    if (params.get("add")) router.replace("/holdings");
  }, [params, router]);

  const summary = useMemo(() => summarize(holdings, rates, profile.defaultSaleDeductionPct), [holdings, rates, profile]);
  const sorted = [...summary.valuations].sort((a, b) =>
    a.holding.metal === b.holding.metal ? (b.holding.purchaseDate ?? "").localeCompare(a.holding.purchaseDate ?? "") : a.holding.metal === "gold" ? -1 : 1,
  );

  async function save(d: HoldingDraft) {
    const ts = new Date().toISOString();
    if (editing === "new") {
      await db.holdings.add({ ...d, id: newId(), profileId: profile.id, createdAt: ts, updatedAt: ts });
    } else if (editing) {
      await db.holdings.put({ ...editing, ...d, updatedAt: ts });
    }
    setEditing(null);
  }

  async function remove(h: Holding) {
    if (confirm(`Delete "${h.name}"? This cannot be undone (unless you have a backup).`)) await db.holdings.delete(h.id);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Holdings</h1>
          <p className="text-sm text-muted">{holdings.length} item{holdings.length === 1 ? "" : "s"} · {formatINR(summary.total.totalPaid)} paid</p>
        </div>
        <Button onClick={() => setEditing("new")}>+ Add</Button>
      </div>

      {profile.isSample && <SampleBanner>This is the demo profile. Create your own profile in Settings.</SampleBanner>}

      {holdings.length === 0 ? (
        <Card className="py-10 text-center">
          <p className="font-medium">Nothing here yet</p>
          <p className="mt-1 text-sm text-muted">Add jewellery, coins, bars or digital gold and silver.</p>
          <Button className="mt-4" onClick={() => setEditing("new")}>Add your first holding</Button>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {sorted.map((v) => <HoldingCard key={v.holding.id} v={v} onEdit={() => setEditing(v.holding)} onDelete={() => remove(v.holding)} />)}
        </div>
      )}

      <Modal open={editing !== null} title={editing === "new" ? "Add holding" : "Edit holding"} onClose={() => setEditing(null)}>
        <HoldingForm initial={editing && editing !== "new" ? editing : undefined} onSubmit={save} onCancel={() => setEditing(null)} />
      </Modal>
    </div>
  );
}

function HoldingCard({ v, onEdit, onDelete }: { v: HoldingValuation; onEdit: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const h = v.holding;
  const rise = v.rate && v.breakEvenRate ? ((v.breakEvenRate - v.rate.pricePerGram) / v.rate.pricePerGram) * 100 : null;

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={h.metal}>{METAL_LABEL[h.metal]} {h.purity}</Badge>
            <Badge>{h.form}</Badge>
            {h.origin !== "purchase" && <Badge>{h.origin.replace("-", " ")}</Badge>}
          </div>
          <h3 className="mt-2 truncate text-lg font-semibold">{h.name}</h3>
          <p className="num text-sm text-muted">
            {formatGrams(h.weightGrams)} · {formatGrams(v.pureGrams)} pure{h.purchaseDate && ` · ${formatDate(h.purchaseDate)}`}
          </p>
        </div>
        <div className="text-right">
          <p className="num text-lg font-semibold">{v.marketValue !== null ? formatINR(v.marketValue) : "—"}</p>
          <p className="text-sm"><Change amount={v.profitLoss} /></p>
          {v.profitLossPct !== null && <p className={cx("num text-xs", v.profitLoss! < 0 ? "text-neg" : "text-pos")}>{formatPct(v.profitLossPct)}</p>}
        </div>
      </div>

      {v.rate ? (
        <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-surface-2 p-3 text-sm">
          <Stat label="Paid" value={formatINR(h.totalPaid)} />
          <Stat label={`Sale est. (−${v.saleDeductionPct}%)`} value={formatINR(v.saleValue!)} />
          <Stat label="Break-even" value={v.breakEvenRate ? `${formatINR(v.breakEvenRate)}/g` : "—"} />
        </div>
      ) : (
        <p className="mt-4 rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn">
          No {METAL_LABEL[h.metal].toLowerCase()} {purityInfo(h.purity).label} rate saved, so this can&apos;t be valued. <Link href="/rates" className="font-semibold underline">Add it</Link>
        </p>
      )}

      {v.rate && rise !== null && (
        <p className="mt-2 text-xs text-muted">
          {rise > 0
            ? `The ${h.purity} rate must rise ${formatPct(rise, { signed: false })} from ${formatINR(v.rate.pricePerGram)}/g for this to reach what you paid.`
            : `Today's ${h.purity} rate is ${formatPct(-rise, { signed: false })} above your break-even rate.`}
        </p>
      )}

      <div className="mt-3 flex items-center justify-between">
        <button type="button" onClick={() => setOpen((o) => !o)} className="text-sm font-medium text-gold" aria-expanded={open}>
          {open ? "Hide details" : "Cost breakdown & details"}
        </button>
        <div className="flex gap-1">
          <Button variant="ghost" className="min-h-8 px-3" onClick={onEdit}>Edit</Button>
          <Button variant="danger" className="min-h-8 px-3" onClick={onDelete}>Delete</Button>
        </div>
      </div>

      {open && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <CostBars h={h} />
          {v.rate && <RateStatus rate={v.rate} />}
          {h.notes && <p className="text-sm text-muted">{h.notes}</p>}
        </div>
      )}
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-xs text-muted">{label}</p>
      <p className="num truncate font-medium">{value}</p>
    </div>
  );
}

/** Shows where each rupee went: metal, making, GST, other, and anything not accounted for. */
function CostBars({ h }: { h: Holding }) {
  const c = h.cost;
  if (!c) return <p className="text-sm text-muted">No cost breakdown entered. Edit this holding to add metal value, making charges and GST from your bill.</p>;
  const parts = [
    { label: "Metal value", v: c.metalValue ?? 0, cls: h.metal === "gold" ? "bg-gold" : "bg-silver" },
    { label: "Making charges", v: c.makingCharges ?? 0, cls: "bg-warn" },
    { label: "GST", v: c.gst ?? 0, cls: "bg-muted" },
    { label: "Other", v: c.other ?? 0, cls: "bg-neg/60" },
  ];
  const sum = parts.reduce((s, p) => s + p.v, 0);
  const rest = h.totalPaid - sum;
  if (Math.abs(rest) >= 1) parts.push({ label: rest > 0 ? "Not accounted for" : "Over the total", v: Math.abs(rest), cls: "bg-line" });
  const base = Math.max(h.totalPaid, sum) || 1;
  return (
    <div>
      <p className="mb-2 text-xs text-muted">Where your {formatINR(h.totalPaid)} went. Only the metal value counts towards what you could sell for.</p>
      <div className="flex h-3 overflow-hidden rounded-full bg-surface-2">
        {parts.filter((p) => p.v > 0).map((p) => <div key={p.label} className={p.cls} style={{ width: `${(p.v / base) * 100}%` }} title={p.label} />)}
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        {parts.filter((p) => p.v > 0).map((p) => (
          <div key={p.label} className="flex items-center justify-between gap-2">
            <dt className="flex items-center gap-1.5 text-muted"><span className={cx("h-2 w-2 rounded-full", p.cls)} />{p.label}</dt>
            <dd className="num">{formatINR(p.v)} <span className="text-xs text-muted">{((p.v / h.totalPaid) * 100 || 0).toFixed(0)}%</span></dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
