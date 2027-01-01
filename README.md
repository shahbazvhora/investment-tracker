# Metal Tracker: gold & silver

A personal tracker for gold and silver holdings in India. It shows market value, estimated sale value, profit/loss, pure grams, break-even rate and today's rates. There's no login: each person's data stays in their own browser (IndexedDB), and you can back it up as JSON or CSV.

## Run

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # unit tests (calculations, formatting, XIRR, backup/import)
npm run typecheck && npm run lint
npm run build
```

To try it, click **"Try it with sample data"** on the first screen. Sample data is labelled SAMPLE everywhere, and you can remove it in Settings.

## Deploy

Push to GitHub and import the repo on **Vercel** (free). No settings are needed.
Vercel is the recommended host because Phase 3 adds a small server route that keeps the price API key secret. GitHub Pages only serves static files, so it can't hold a secret key.

## Data model (`src/lib/types.ts`)

| Record | Key fields | Notes |
|---|---|---|
| Profile | name, dob?, city?, defaultSaleDeductionPct, goalPureGrams | Several people per device. No login. |
| Holding | profileId, metal, purity, form, weightGrams, totalPaid, cost{metalValue, makingCharges, gst, other}, origin, saleDeductionPct? | `totalPaid` is the cost basis. `origin` stops SIP metal being counted twice. |
| RateEntry | metal, purity, pricePerGram, date, recordedAt, source | Shared by all profiles. Every rate keeps its source and time. |
| Plan | kind (jeweller/digital), metal, purity, monthlyAmount, dayOfMonth, startDate, tenureMonths?, maturityDate?, defaultMode (rupees/grams), expectedBonus?, appSellRate? | A jeweller scheme or digital app. |
| PlanEntry | planId, type (payment/bonus/withdrawal), date, amount, mode, grams?, rate?, gst?, rupeesOut?, holdingId? | Rupees and grams are kept as separate balances. A withdrawal with `holdingId` moved metal into a holding. |
| AppSettings | activeProfileId, theme, staleAfterHours | |

## Calculation rules (`src/lib/calc.ts`)

- Pure grams = weight × karat / 24 (gold) or × fineness / 1000 (silver)
- Value = weight × the rate for the **same** purity. A missing rate means "not valued". There is never a fallback.
- Sale value = market value × (1 − deduction %)
- Break-even rate = total paid / weight
- Rates older than the stale threshold are marked OLD.

## SIP rules (`src/lib/sip.ts`)

- Payments held as **rupees** stay rupees (valued 1:1) and never appear as grams.
- Payments booked as **grams** are valued at the Indian retail rate for the plan's purity.
- Digital: sale value = grams × the app's sell rate. Without that rate, the sale value is unknown (not guessed).
- Bonuses add value but not cost. An expected bonus is not counted until it is recorded.
- Redeeming or converting moves the plan's cost basis into a new holding, so metal and cost are counted once.
- XIRR uses dated payments; conversions count at cost. It is hidden under 3 months of history.
- The goal estimate assumes prices stay at today's rate and active plans continue (digital includes 3% GST).

## Prices (Phase 3)

- **Indian retail rates** (22K, 24K, silver…) are entered by you. No free source may legally show them in a public app (see the source comparison in the project notes).
- **International reference**: [Frankfurter](https://frankfurter.dev) gold/silver in USD and USD/INR (free, no key, commercial use allowed). It goes through `/api/market`, which validates the range and caches responses (past ranges for 30 days). It is always labelled "international, excl. duty & GST" and is never used as a retail rate.
- **History**: daily since 1991 is stored in IndexedDB (`market` table). The last 400 days load first. Older blocks are fetched in the background with fixed boundaries, so the cache serves everyone. Ranges before 2021 are limited upstream to 10 requests/min, so they are spaced out and retried.
- **Estimates** (optional, Settings): your last retail rate × the international move since then. They are labelled ESTIMATE and never saved.
- **If the source fails**, the last saved data is shown marked OLD, and manual entry keeps working.

## Patterns (Phase 4, `src/lib/patterns.ts`)

Everything here is calculated on the international price in rupees (Frankfurter, since 1991):
- Yearly returns: last price of each year vs the year before. Part-years are marked.
- Seasonality: average and median return for each calendar month, and the share of years it rose, compared with the typical size of a monthly swing.
- Biggest falls: peak-to-trough falls (≥10% for gold, ≥15% for silver), how long each fall lasted, and how long it took to get back to the peak.
- 50- and 200-day moving averages, and rolling 1-year volatility (annualised, from daily log returns).
- What drove each year: (1 + ₹ change) = (1 + $ change) × (1 + USD/INR change). Each year is labelled metal, rupee, both, or offsetting. There's also an indexed chart (all three series start at 100), so no chart has two y-axes.

Each chart carries a plain-English explanation generated from the data.

## Outlook (Phase 5)

`/outlook` (Markets → Outlook) shows low / middle / high ranges for 1, 3 and 12 months. Logic is in `src/lib/outlook.ts`, tested in `src/lib/__tests__/outlook.test.ts`.

- **Models:** price stays the same (baseline), long-run growth (10-year average), recent trend (last 12 months), past moves (10th/50th/90th percentile of every past move of the same length).
- **Backtest:** one forecast per month since the mid-1990s, each using only prices known on that day. All models are scored on the same dates: average miss, and how often the real price landed inside the range (target 80%).
- **Middle:** the model with the smallest misses, only if it beat "price stays the same". Otherwise the page says so and the middle is today's price. **Range:** the model whose past coverage was closest to 80%.
- The page shows past coverage honestly (about 70–75% for gold, so real outcomes can be wider than shown).
- Ranges apply to the international price in rupees. Applied to your saved retail rate, they are labelled ESTIMATE.
- **What-if slider:** moves only the chosen metal. Rupees held in schemes stay put. It also shows the break-even move.
- No guaranteed prices and no buy or sell signals.

