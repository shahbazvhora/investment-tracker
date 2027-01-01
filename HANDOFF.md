# Handoff: Metal Tracker (gold + silver)

Status as of 1 Jan 2027. Read this first, then `README.md` for the rules and data model.

## What it is

A local-first web app for anyone in India to track gold and silver investments and see where they stand. There is no login: each person is a local profile (name, date of birth, city, goals) stored in the browser's IndexedDB. It is meant to deploy free on Vercel.

**Stack:**
- Next.js 16.5 (App Router, Turbopack) and React 19
- TypeScript and Tailwind v4
- Dexie (IndexedDB) and Recharts
- Vitest for tests

> `AGENTS.md`: this Next.js version has breaking changes. Read `node_modules/next/dist/docs/` before changing framework-level code.

## Phases

| Phase | Scope | Status |
|---|---|---|
| 1 | Profiles, holdings, manual rates, calculations, Home, Holdings, backup (JSON/CSV) | ✅ approved |
| 2 | SIP plans: jeweller scheme (rupees or grams) and digital gold, calendar, avg cost/g, goal, convert to holding | ✅ approved |
| 3 | Live international prices (Frankfurter) + history since 1991, manual Indian retail rates | ✅ approved |
| 4 | Patterns: yearly returns, seasonality, falls and recovery, MA50/200, volatility, USD vs USD/INR drivers | ✅ approved |
| 5 | Outlook: 1/3/12-month ranges, backtests vs "price stays the same", what-if slider | ✅ built, **waiting for approval** |
| 6 | Price alerts, and optional login with phone/laptop sync | ⏳ next |

## Where things live

```
src/lib/          pure logic, all unit-tested (src/lib/__tests__, 97 tests)
  calc.ts         pure grams, value at same-purity rate, P/L, break-even, summaries
  sip.ts          plan ledger (grams pot + rupees pot), metrics, schedule, goal estimate
  portfolio.ts    holdings + plans combined, XIRR
  xirr.ts         XIRR by bisection (hidden under 90 days of history)
  market.ts       Frankfurter parsing, backfill ranges, retail ESTIMATE
  marketSync.ts   refresh + paced backfill (handles the 429 rate limit)
  patterns.ts     Phase 4 stats
  outlook.ts      Phase 5 models + walk-forward backtest + what-if
  backup.ts/repo.ts  export/import, sample data, plan -> holding conversion
  db.ts           Dexie schema v3 (profiles, holdings, rates, settings, plans, planEntries, market)
src/app/          pages: / holdings sip sip/plan rates patterns outlook settings
src/app/api/market/route.ts   only server code: proxy + cache for Frankfurter (no API key needed)
src/components/   AppProvider (all data via useLiveQuery), AppShell, ui, forms, Market widgets
```

## Rules that must not break

- **Value at the rate for the same purity.** Never apply the 24K rate to 22K metal. A holding with no rate for its purity is left unvalued, not guessed.
- **Rupees in a jeweller scheme are rupees, not grams,** until they are booked as grams.
- **Never invent prices.**
  - Sample data is labelled SAMPLE.
  - An international price converted to rupees is never shown as an Indian retail rate. Derived retail numbers are labelled ESTIMATE and never saved.
  - Stale rates are marked OLD.
- **Every rate has a source and a time.** "Last updated" is always shown.
- **Outlook shows ranges, not predictions.**
  - Every model is compared with "price stays the same", and the page says plainly when a model doesn't beat it.
  - No buy or sell signals.
  - Each chart has a one-sentence plain-English explanation.
- **Indian number format** (₹1,17,830) and a real minus sign "−".
- **Secrets stay on the server,** in `route.ts` and env vars, never in client code.

## Decisions made (and why)

- **Price source: Frankfurter + manual.** Frankfurter is free, needs no key, and allows caching and commercial use. It has gold and silver (XAU/XAG) and USD/INR back to 1991. No free, scrape-allowed source of Indian retail rates was found, so users enter their jeweller's rate.
- **Frankfurter's rate limit:** ranges before 2021 are limited to 10 requests per minute. The backfill uses fixed 5-year blocks, waits between requests, retries on 429, and the server caches responses for 30 days.
- **Market history is not included in backups.** It downloads again.
- **Outlook findings (gold):**
  - "Past moves" and "Long-run growth" beat "stays the same" over 3 and 12 months. "Recent trend" doesn't.
  - Over 1 month, nothing meaningfully beats "stays the same".
  - Ranges aimed at 80% held only 70–75% of the time in past tests. The page says so.

## How to run and check

```bash
npm install
npm run dev          # http://localhost:3000  (add -- -H 0.0.0.0 to test from a phone)
npm test             # 97 unit tests
npm run typecheck && npm run lint && npm run build
```

Try it: on first run choose **Try with sample data**. Then go to Markets; history since 1991 takes a few minutes to download in the background.

I also ran browser checks with puppeteer-core against `next start`. These scripts are not in the repo.

## Next: Phase 6 plan

1. **Price alerts (local, no server).**
   - The user sets rules per metal and purity: "22K below ₹X", "international gold ±Y% in a day", and "my holdings reach ₹Z or the break-even rate".
   - Rules are checked whenever rates refresh or a manual rate is saved.
   - Alerts appear in the app (banner plus an Alerts list). Browser Notifications are used only if the user allows them.
   - Honest limit: without a server, alerts only fire while the app is open. Say this in the UI.
   - Needs: Dexie v4 `alerts` table, `src/lib/alerts.ts` with tests, a Settings or Alerts page, and alerts added to backups.
2. **Optional login and sync.** The app must keep working fully without an account.
   - Simplest free option: Supabase (auth via email magic link or phone OTP, plus Postgres with row-level security).
   - Sync: each local record syncs by `id` and `updatedAt`, and the last write wins.
   - Keys go in Vercel env vars. The anon key is public by design; service keys stay server-only.
   - Decide with the user: which provider, whether phone OTP is needed (it costs money; email is free), and how to merge when both devices have data.
3. **Later ideas:**
   - Installable PWA and offline use.
   - More purities (20K, 23K).
   - Making charges by jeweller.
   - Sharing a read-only summary.

## Open items

- Phase 5 needs user approval.
- First deploy to Vercel has not happened yet. Nothing beyond defaults is needed: no env vars, and `/api/market` runs as a serverless function.
