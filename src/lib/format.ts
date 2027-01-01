// Indian number formatting: 1,17,830 (lakh/crore grouping).

const intFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

export function formatNumberIN(n: number, decimals = 0): string {
  if (decimals === 0) return intFmt.format(Math.round(n) === 0 ? 0 : n);
  return new Intl.NumberFormat("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
}

/** ₹1,17,830. Negative values get a real minus sign: −₹22,170. */
export function formatINR(n: number, opts: { decimals?: number; signed?: boolean } = {}): string {
  const { decimals = 0, signed = false } = opts;
  const rounded = Number(n.toFixed(decimals));
  const body = `₹${formatNumberIN(Math.abs(rounded), decimals)}`;
  if (rounded < 0) return `−${body}`;
  if (signed && rounded > 0) return `+${body}`;
  return body;
}

export function formatPct(n: number, opts: { decimals?: number; signed?: boolean } = {}): string {
  const { decimals = 1, signed = true } = opts;
  const rounded = Number(n.toFixed(decimals));
  const body = `${formatNumberIN(Math.abs(rounded), decimals)}%`;
  if (rounded < 0) return `−${body}`;
  if (signed && rounded > 0) return `+${body}`;
  return body;
}

export function formatGrams(n: number, decimals = 3): string {
  return `${formatNumberIN(n, decimals)} g`;
}

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
});

/** yyyy-mm-dd → "1 Jan 2027" (no timezone shifting). */
export function formatDate(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  return dateFmt.format(new Date(y, m - 1, d));
}

export function formatDateTime(iso: string): string {
  return dateTimeFmt.format(new Date(iso));
}

/** "3 hours ago" style label for "last updated". */
export function timeAgo(iso: string, now: Date): string {
  const mins = Math.round((now.getTime() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** Today's date in India as yyyy-mm-dd. */
export function todayIST(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
}
