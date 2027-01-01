"use client";

import { isStale } from "@/lib/calc";
import { formatDate, formatDateTime, timeAgo } from "@/lib/format";
import type { RateEntry } from "@/lib/types";
import { useApp } from "./AppProvider";
import { Badge } from "./ui";

export function SourceBadge({ source }: { source: string }) {
  if (source === "sample") return <Badge tone="warn">SAMPLE</Badge>;
  if (source === "manual") return <Badge>Manual</Badge>;
  return <Badge tone="pos">{source}</Badge>;
}

/** "Last updated" line shown with every rate: source, age, and an OLD flag when stale. */
export function RateStatus({ rate }: { rate: RateEntry }) {
  const { now, settings } = useApp();
  const stale = isStale(rate, now, settings.staleAfterHours);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted" title={`Saved ${formatDateTime(rate.recordedAt)}`}>
      <SourceBadge source={rate.source} />
      {stale && <Badge tone="warn">OLD</Badge>}
      <span>Rate for {formatDate(rate.date)} · updated {timeAgo(rate.recordedAt, now)}</span>
    </div>
  );
}
