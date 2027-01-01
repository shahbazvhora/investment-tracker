"use client";

import { useRef, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { ProfileForm } from "@/components/ProfileForm";
import { Badge, Button, Card, Modal, SectionTitle, Segmented } from "@/components/ui";
import { csvToHoldings, csvToRates, holdingsToCsv, parseBackup, ratesToCsv } from "@/lib/backup";
import { deleteProfile, newId, updateSettings } from "@/lib/db";
import { todayIST } from "@/lib/format";
import { exportAll, importBackup, removeSampleData } from "@/lib/repo";
import type { ThemePref } from "@/lib/types";

function download(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

type ImportKind = "json" | "holdings" | "rates";

export default function SettingsPage() {
  const { db, settings, profiles, profile, holdings, rates } = useApp();
  const [editing, setEditing] = useState<"edit" | "new" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [importKind, setImportKind] = useState<ImportKind>("json");
  const hasSample = profiles.some((p) => p.isSample) || rates.some((r) => r.source === "sample");
  const stamp = todayIST();

  function pick(kind: ImportKind) {
    setImportKind(kind);
    setMsg(null);
    fileRef.current?.click();
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    try {
      if (importKind === "json") {
        const backup = parseBackup(text);
        const replace = confirm(
          `Backup has ${backup.profiles.length} profile(s), ${backup.holdings.length} holding(s), ${backup.rates.length} rate(s).\n\nOK = REPLACE everything on this device with the backup.\nCancel = MERGE it with what's here.`,
        );
        await importBackup(db, backup, replace ? "replace" : "merge");
        setMsg({ ok: true, text: `Backup ${replace ? "restored" : "merged"}.` });
      } else if (importKind === "holdings") {
        const { holdings: hs, errors } = csvToHoldings(text, profile.id, newId);
        await db.holdings.bulkAdd(hs);
        setMsg({ ok: errors.length === 0, text: `Added ${hs.length} holding(s) to ${profile.name}.${errors.length ? ` Skipped ${errors.length}: ${errors.slice(0, 3).join("; ")}` : ""}` });
      } else {
        const { rates: rs, errors } = csvToRates(text, newId);
        await db.rates.bulkAdd(rs);
        setMsg({ ok: errors.length === 0, text: `Added ${rs.length} rate(s).${errors.length ? ` Skipped ${errors.length}: ${errors.slice(0, 3).join("; ")}` : ""}` });
      }
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Import failed." });
    }
  }

  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-semibold">Settings</h1>

      <Card>
        <SectionTitle title="Profile" action={<Button variant="outline" onClick={() => setEditing("edit")}>Edit</Button>} />
        <p className="text-lg font-semibold">{profile.name} {profile.isSample && <Badge tone="warn">SAMPLE</Badge>}</p>
        <p className="text-sm text-muted">
          {[profile.city, profile.dob && `Born ${profile.dob}`, `${profile.defaultSaleDeductionPct}% sale deduction`].filter(Boolean).join(" · ")}
        </p>
        <div className="mt-4 border-t border-line pt-4">
          <p className="mb-2 text-sm font-medium">People on this device</p>
          <ul className="space-y-1">
            {profiles.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-surface-2">
                <button type="button" className="text-left text-sm" onClick={() => updateSettings(db, { activeProfileId: p.id })}>
                  {p.name} {p.id === profile.id && <Badge tone="gold">active</Badge>}
                </button>
                <Button
                  variant="danger"
                  className="min-h-8 px-3 text-xs"
                  onClick={() => confirm(`Delete ${p.name} and all their holdings? Export a backup first if unsure.`) && deleteProfile(db, p.id)}
                >
                  Delete
                </Button>
              </li>
            ))}
          </ul>
          <Button variant="outline" className="mt-3" onClick={() => setEditing("new")}>+ Add a person</Button>
          <p className="mt-2 text-xs text-muted">Useful for family members. Rates are shared; holdings are separate.</p>
        </div>
      </Card>

      <Card>
        <SectionTitle title="Appearance & rates" />
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm">Theme</span>
            <Segmented<ThemePref>
              value={settings.theme}
              onChange={(theme) => updateSettings(db, { theme })}
              options={[{ value: "system", label: "Auto" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm">Mark a rate as old after</span>
            <Segmented<string>
              value={String(settings.staleAfterHours)}
              onChange={(v) => updateSettings(db, { staleAfterHours: Number(v) })}
              options={[{ value: "12", label: "12 h" }, { value: "24", label: "1 day" }, { value: "72", label: "3 days" }]}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm">
              Show estimates
              <span className="block text-xs text-muted">Your last retail rate moved with the international price. Always labelled ESTIMATE, never saved.</span>
            </span>
            <Segmented<string>
              value={settings.showEstimates === false ? "off" : "on"}
              onChange={(v) => updateSettings(db, { showEstimates: v === "on" })}
              options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]}
            />
          </div>
        </div>
      </Card>

      <Card>
        <SectionTitle title="Backup" hint="Your data lives only in this browser. Clearing browser data deletes it, so export a backup now and then." />
        <div className="flex flex-wrap gap-2">
          <Button onClick={async () => download(`metal-tracker-backup-${stamp}.json`, JSON.stringify(await exportAll(db), null, 2), "application/json")}>Export everything (JSON)</Button>
          <Button variant="outline" onClick={() => download(`holdings-${profile.name}-${stamp}.csv`, holdingsToCsv(holdings), "text/csv")}>Holdings CSV</Button>
          <Button variant="outline" onClick={() => download(`rates-${stamp}.csv`, ratesToCsv(rates), "text/csv")}>Rates CSV</Button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
          <Button variant="outline" onClick={() => pick("json")}>Import backup (JSON)</Button>
          <Button variant="outline" onClick={() => pick("holdings")}>Import holdings CSV</Button>
          <Button variant="outline" onClick={() => pick("rates")}>Import rates CSV</Button>
          <input ref={fileRef} type="file" accept={importKind === "json" ? ".json,application/json" : ".csv,text/csv"} className="hidden" onChange={onFile} />
        </div>
        <p className="mt-2 text-xs text-muted">CSV columns match the exported files. Holdings are added to the active person ({profile.name}).</p>
        {msg && <p className={`mt-3 whitespace-pre-line text-sm ${msg.ok ? "text-pos" : "text-neg"}`}>{msg.text}</p>}
      </Card>

      {hasSample && (
        <Card>
          <SectionTitle title="Sample data" hint="Removes the demo profile, its holdings and every rate marked SAMPLE. Your own data stays." />
          <Button variant="danger" className="border border-neg/30" onClick={() => confirm("Remove all sample data?") && removeSampleData(db)}>Remove sample data</Button>
        </Card>
      )}

      <Modal open={editing !== null} title={editing === "new" ? "Add a person" : "Edit profile"} onClose={() => setEditing(null)}>
        <ProfileForm
          initial={editing === "edit" ? profile : undefined}
          submitLabel={editing === "new" ? "Add" : "Save"}
          onCancel={() => setEditing(null)}
          onSubmit={async (draft) => {
            if (editing === "edit") {
              await db.profiles.put({ ...profile, ...draft });
            } else {
              const id = newId();
              await db.profiles.add({ ...draft, id, createdAt: new Date().toISOString() });
              await updateSettings(db, { activeProfileId: id });
            }
            setEditing(null);
          }}
        />
      </Modal>
    </div>
  );
}
