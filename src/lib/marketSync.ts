"use client";

import { getSettings, marketStore, updateSettings, type TrackerDB } from "./db";
import { MarketError, RATE_LIMITED_BEFORE, apiFetcher, backfillStep, marketStoreEarliest, nextBackfillRange, syncRecent } from "./market";
import { todayIST } from "./format";

let running: Promise<void> | null = null;
let backfilling = false;

/**
 * Brings international prices up to date. Skips if synced within `minAgeMs` unless forced.
 * On failure the last saved data stays, and the error is recorded for the UI.
 */
export function refreshMarket(db: TrackerDB, { force = false, minAgeMs = 60 * 60 * 1000 } = {}): Promise<void> {
  if (running) return running;
  running = (async () => {
    const s = await getSettings(db);
    const last = s.marketLastSuccessAt ? Date.parse(s.marketLastSuccessAt) : 0;
    if (!force && Date.now() - last < minAgeMs) return;
    const attempt = new Date().toISOString();
    try {
      await syncRecent(marketStore(db), apiFetcher, todayIST());
      await updateSettings(db, { marketLastSuccessAt: new Date().toISOString(), marketLastAttemptAt: attempt, marketLastError: undefined });
    } catch (e) {
      await updateSettings(db, { marketLastAttemptAt: attempt, marketLastError: e instanceof Error ? e.message : "Price source failed" });
    }
  })().finally(() => { running = null; });
  return running;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Loads older history block by block until 1991. Older ranges are rate-limited upstream
 * (10 requests/minute), so those requests are spaced out and retried after a 429.
 * Safe to call repeatedly; stops quietly on other errors and resumes next time.
 */
export async function backfillMarket(db: TrackerDB, onProgress?: () => void) {
  if (backfilling) return;
  backfilling = true;
  try {
    const s = await getSettings(db);
    if (s.marketHistoryComplete) return;
    const store = marketStore(db);
    for (let i = 0, retries = 0; i < 60; i++) {
      const range = nextBackfillRange(await marketStoreEarliest(store));
      if (!range) { await updateSettings(db, { marketHistoryComplete: true }); return; }
      try {
        const more = await backfillStep(store, apiFetcher);
        retries = 0;
        onProgress?.();
        if (!more) { await updateSettings(db, { marketHistoryComplete: true }); return; }
        await sleep(range.from < RATE_LIMITED_BEFORE ? 7000 : 500);
      } catch (e) {
        if (e instanceof MarketError && e.status === 429 && retries < 5) {
          retries++;
          await sleep(((e.retryAfterSec ?? 60) + 5) * 1000);
          continue;
        }
        return;
      }
    }
  } finally {
    backfilling = false;
  }
}
