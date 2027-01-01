"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

const TABS = [
  { href: "/rates", label: "Rates" },
  { href: "/patterns", label: "Patterns" },
  { href: "/outlook", label: "Outlook" },
];

/** Sub-navigation for the Markets section. */
export function MarketTabs() {
  const path = usePathname();
  return (
    <nav className="inline-flex rounded-xl border border-line bg-surface-2 p-1" aria-label="Markets">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={path.startsWith(t.href) ? "page" : undefined}
          className={cx("rounded-lg px-4 py-1.5 text-sm font-medium", path.startsWith(t.href) ? "bg-surface shadow-sm" : "text-muted")}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
