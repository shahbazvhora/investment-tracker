"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { DEFAULT_SETTINGS, getDB, type TrackerDB } from "@/lib/db";
import { todayIST } from "@/lib/format";
import type { MarketDay } from "@/lib/market";
import { backfillMarket, refreshMarket } from "@/lib/marketSync";
import type { AppSettings, Holding, Plan, PlanEntry, Profile, RateEntry, ThemePref } from "@/lib/types";
import { AppShell } from "./AppShell";
import { Onboarding } from "./Onboarding";

interface AppState {
  db: TrackerDB;
  settings: AppSettings;
  profiles: Profile[];
  profile: Profile;
  holdings: Holding[];
  rates: RateEntry[];
  plans: Plan[];
  planEntries: PlanEntry[];
  /** International prices (Frankfurter), oldest first. */
  market: MarketDay[];
  now: Date;
  /** Today in India, yyyy-mm-dd. */
  today: string;
}

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}

export function applyTheme(theme: ThemePref) {
  try { localStorage.setItem("theme", theme); } catch {}
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const id = setInterval(tick, intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Everything is client-only: data lives in IndexedDB, so nothing renders on the server. */
export function AppProvider({ children }: { children: ReactNode }) {
  const now = useNow();
  return now ? <Loaded now={now}>{children}</Loaded> : <Splash />;
}

function Loaded({ now, children }: { now: Date; children: ReactNode }) {
  const db = getDB();
  const data = useLiveQuery(async () => {
    const [settings, profiles, rates, market] = await Promise.all([
      db.settings.get("settings"), db.profiles.toArray(), db.rates.toArray(), db.market.orderBy("date").toArray(),
    ]);
    const s = settings ?? DEFAULT_SETTINGS;
    const profile = profiles.find((p) => p.id === s.activeProfileId) ?? profiles[0];
    const [holdings, plans, planEntries] = profile
      ? await Promise.all([
          db.holdings.where("profileId").equals(profile.id).toArray(),
          db.plans.where("profileId").equals(profile.id).toArray(),
          db.planEntries.where("profileId").equals(profile.id).toArray(),
        ])
      : [[], [], []];
    return { settings: s, profiles, profile, rates, holdings, plans, planEntries, market };
  }, [db]);

  // Fetch international prices when the app opens, then fill in history in the background.
  useEffect(() => {
    refreshMarket(db).then(() => backfillMarket(db));
  }, [db]);

  useEffect(() => {
    if (!data) return;
    applyTheme(data.settings.theme);
    if (data.settings.theme !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [data]);

  const value = useMemo(
    () => (data?.profile ? { db, now, today: todayIST(now), ...data, profile: data.profile } : null),
    [data, db, now],
  );

  if (!data) return <Splash />;
  if (!value) return <Onboarding />;
  return (
    <Ctx.Provider value={value}>
      <AppShell>{children}</AppShell>
    </Ctx.Provider>
  );
}

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <div className="h-10 w-10 animate-pulse rounded-full bg-gold-soft" aria-label="Loading" />
    </div>
  );
}
