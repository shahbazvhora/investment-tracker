import { validRange, type FrankfurterRow } from "@/lib/market";

// Proxies Frankfurter (free, no key). Going through our server lets us cache responses,
// switch providers later without touching the app, and keep any future API key secret.
const UPSTREAM = "https://api.frankfurter.dev/v2/rates";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const err = validRange(from, to);
  if (err) return Response.json({ error: err }, { status: 400 });

  const upstream = `${UPSTREAM}?base=USD&quotes=INR,XAU,XAG&from=${from}&to=${to}`;
  try {
    const today = new Date().toISOString().slice(0, 10);
    const past = to! < today;
    // Past ranges never change, so cache them for a month; everyone asks for the same blocks.
    const res = await fetch(upstream, { next: { revalidate: past ? 86400 * 30 : 3600 }, signal: AbortSignal.timeout(20000) });
    if (res.status === 429) {
      const retry = res.headers.get("Retry-After") ?? "60";
      return Response.json({ error: "Price source is busy. Retrying shortly." }, { status: 429, headers: { "Retry-After": retry } });
    }
    if (!res.ok) return Response.json({ error: `Price source returned ${res.status}` }, { status: 502 });
    const rows = (await res.json()) as FrankfurterRow[];
    if (!Array.isArray(rows)) return Response.json({ error: "Unexpected response from price source" }, { status: 502 });
    const clean = rows
      .filter((r) => r && typeof r.date === "string" && typeof r.rate === "number" && r.date >= from! && r.date <= to!)
      .map(({ date, base, quote, rate }) => ({ date, base, quote, rate }));
    const maxAge = past ? 86400 * 30 : 3600;
    return Response.json(clean, { headers: { "Cache-Control": `public, s-maxage=${maxAge}, stale-while-revalidate=86400` } });
  } catch {
    return Response.json({ error: "Price source is unreachable. Showing your last saved data." }, { status: 503 });
  }
}
