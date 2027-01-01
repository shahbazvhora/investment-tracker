"use client";

import { getDB, getSettings, newId } from "@/lib/db";
import { loadSample } from "@/lib/repo";
import { ProfileForm } from "./ProfileForm";
import { Button } from "./ui";

export function Onboarding() {
  const db = getDB();
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <div className="mb-8">
        <span className="relative mb-6 block h-12 w-12" aria-hidden>
          <span className="absolute left-0 top-0 h-9 w-9 rounded-full bg-gold" />
          <span className="absolute bottom-0 right-0 h-9 w-9 rounded-full border-4 border-bg bg-silver" />
        </span>
        <h1 className="font-display text-3xl font-semibold tracking-tight">Know what your gold and silver are worth</h1>
        <p className="mt-3 text-muted">
          Track value, profit or loss and pure grams. There&apos;s no sign-up: your data stays in this browser.
        </p>
      </div>

      <div className="rounded-3xl border border-line bg-surface p-5">
        <ProfileForm
          submitLabel="Start tracking"
          onSubmit={async (draft) => {
            const id = newId();
            await db.transaction("rw", db.profiles, db.settings, async () => {
              await db.profiles.add({ ...draft, id, createdAt: new Date().toISOString() });
              await db.settings.put({ ...(await getSettings(db)), activeProfileId: id });
            });
          }}
        />
      </div>

      <div className="mt-6 text-center">
        <Button variant="ghost" onClick={() => loadSample(db)}>Just looking? Try it with sample data</Button>
        <p className="mt-1 text-xs text-muted">Sample data is clearly labelled and can be removed in Settings.</p>
      </div>
    </div>
  );
}
