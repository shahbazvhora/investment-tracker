"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { updateSettings } from "@/lib/db";
import type { ThemePref } from "@/lib/types";
import { useApp } from "./AppProvider";
import { cx } from "./ui";

const NAV = [
  { href: "/", label: "Home", icon: "M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z" },
  { href: "/holdings", label: "Holdings", icon: "M4 7h16l-2 12H6L4 7zm4 0a4 4 0 018 0" },
  { href: "/sip", label: "SIP", icon: "M8 2v4m8-4v4M3 9h18M5 5h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2zm4 9l2 2 4-4" },
  { href: "/rates", label: "Markets", icon: "M4 19V5m0 14h16M8 15l3-4 3 2 4-6", also: ["/patterns", "/outlook"] },
  { href: "/settings", label: "Settings", icon: "M12 15a3 3 0 100-6 3 3 0 000 6zm7.4-3a7.4 7.4 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 00-2-1.2L14.5 2h-4l-.4 2.6a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 000 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 002 1.2l.4 2.6h4l.4-2.6a7 7 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z" },
];

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

const NEXT_THEME: Record<ThemePref, ThemePref> = { system: "light", light: "dark", dark: "system" };
const THEME_LABEL: Record<ThemePref, string> = { system: "Auto", light: "Light", dark: "Dark" };

export function AppShell({ children }: { children: ReactNode }) {
  const { db, settings, profiles, profile } = useApp();
  const path = usePathname();
  const active = (href: string) => {
    if (href === "/") return path === "/";
    const n = NAV.find((x) => x.href === href) as { also?: string[] } | undefined;
    return path.startsWith(href) || !!n?.also?.some((a) => path.startsWith(a));
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl">
      <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r border-line px-3 py-6 md:flex">
        <Brand />
        <nav className="mt-8 flex flex-col gap-1">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={cx("flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium", active(n.href) ? "bg-gold-soft text-gold" : "text-muted hover:bg-surface-2")}>
              <Icon d={n.icon} /> {n.label}
            </Link>
          ))}
        </nav>
        <p className="mt-auto px-3 text-xs text-muted">Your data stays in this browser. Export a backup from Settings.</p>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-bg/85 px-4 py-3 backdrop-blur md:px-8">
          <div className="md:hidden"><Brand /></div>
          <div className="ml-auto flex items-center gap-2">
            {profiles.length > 1 ? (
              <select
                aria-label="Active profile"
                value={profile.id}
                onChange={(e) => updateSettings(db, { activeProfileId: e.target.value })}
                className="max-w-40 truncate rounded-xl border border-line bg-surface px-3 py-1.5 text-sm"
              >
                {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            ) : (
              <span className="max-w-40 truncate text-sm text-muted">{profile.name}</span>
            )}
            <button
              type="button"
              onClick={() => updateSettings(db, { theme: NEXT_THEME[settings.theme] })}
              className="rounded-xl border border-line bg-surface px-3 py-1.5 text-sm"
              aria-label={`Theme: ${THEME_LABEL[settings.theme]}. Click to change.`}
            >
              {settings.theme === "dark" ? "☾" : settings.theme === "light" ? "☀" : "◐"} <span className="hidden sm:inline">{THEME_LABEL[settings.theme]}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 pb-28 pt-5 md:px-8 md:pb-10">{children}</main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className={cx("flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium", active(n.href) ? "text-gold" : "text-muted")}>
            <Icon d={n.icon} /> {n.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2 px-1">
      <span className="relative h-7 w-7" aria-hidden>
        <span className="absolute left-0 top-0 h-5 w-5 rounded-full bg-gold" />
        <span className="absolute bottom-0 right-0 h-5 w-5 rounded-full border-2 border-bg bg-silver" />
      </span>
      <span className="font-display text-lg font-semibold tracking-tight">Metal Tracker</span>
    </Link>
  );
}
