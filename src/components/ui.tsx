"use client";

import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { formatINR, formatPct } from "@/lib/format";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("rounded-2xl border border-line bg-surface p-4 sm:p-5", className)}>{children}</section>;
}

export function SectionTitle({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-start justify-between gap-3">
      <div>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">{title}</h2>
        {hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

type BtnVariant = "primary" | "ghost" | "danger" | "outline";
export function Button({ variant = "primary", className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant }) {
  const styles: Record<BtnVariant, string> = {
    primary: "bg-ink text-bg hover:opacity-90",
    outline: "border border-line bg-surface hover:bg-surface-2",
    ghost: "hover:bg-surface-2",
    danger: "text-neg hover:bg-neg/10",
  };
  return (
    <button
      type="button"
      {...rest}
      className={cx(
        "inline-flex min-h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-medium transition disabled:opacity-40",
        styles[variant], className,
      )}
    />
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-neg">{error}</span> : hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

const inputCls = "w-full rounded-xl border border-line bg-surface px-3 py-2.5 outline-none focus:border-gold focus:ring-2 focus:ring-gold/25";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputCls, "num", props.className)} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(inputCls, props.className)} />;
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-xl border border-line bg-surface-2 p-1" role="radiogroup">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx("rounded-lg px-3 py-1.5 text-sm font-medium transition", value === o.value ? "bg-surface shadow-sm" : "text-muted")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

type Tone = "gold" | "silver" | "warn" | "neutral" | "pos" | "neg";
export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  const t: Record<Tone, string> = {
    gold: "bg-gold-soft text-gold",
    silver: "bg-silver-soft text-silver",
    warn: "bg-warn-soft text-warn",
    neutral: "bg-surface-2 text-muted",
    pos: "bg-pos/10 text-pos",
    neg: "bg-neg/10 text-neg",
  };
  return <span className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold", t[tone])}>{children}</span>;
}

export function Change({ amount, pct, className }: { amount: number | null; pct?: number | null; className?: string }) {
  if (amount === null) return <span className={cx("text-muted", className)}>—</span>;
  const tone = Math.round(amount) > 0 ? "text-pos" : Math.round(amount) < 0 ? "text-neg" : "text-muted";
  return (
    <span className={cx("num", tone, className)}>
      {formatINR(amount, { signed: true })}
      {pct != null && <span className="ml-1">({formatPct(pct)})</span>}
    </span>
  );
}

export function Modal({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none rounded-t-3xl border border-line bg-surface p-0 text-ink backdrop:bg-black/40 sm:m-auto sm:max-w-lg sm:rounded-3xl"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-4">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-muted hover:bg-surface-2" aria-label="Close">✕</button>
      </div>
      <div className="px-5 py-4">{open && children}</div>
    </dialog>
  );
}

export function SampleBanner({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-warn">
      <strong className="mr-1">SAMPLE DATA.</strong>
      {children}
    </div>
  );
}

/** Parses "1,40,000" or "140000.5". Returns undefined for empty input. */
export function parseAmount(s: string): number | undefined {
  const t = s.replace(/[,\s₹]/g, "");
  if (t === "") return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

/** Annualised return. Hidden under 3 months of history because it swings wildly. */
export function XirrText({ value, days }: { value: number | null; days: number }) {
  if (value === null) return <span className="text-muted">—</span>;
  if (days < 90) return <span className="text-muted" title="Annual returns over a few weeks swing wildly">After 3 months</span>;
  const r = Math.round(value * 1000);
  return <span className={cx("num", r > 0 ? "text-pos" : r < 0 ? "text-neg" : "")}>{formatPct(value * 100)}/yr</span>;
}

