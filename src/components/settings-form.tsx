"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { patch } from "@/lib/client";
import type { CompanySettings } from "@/lib/types";

const TIMEZONES = [
  "Asia/Calcutta",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
  "UTC",
];

export function SettingsForm({ companyId, initial }: { companyId: string; initial: CompanySettings }) {
  const [settings, setSettings] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof CompanySettings>(k: K, v: CompanySettings[K]) => {
    setSettings((s) => ({ ...s, [k]: v }));
    setSaved(false);
  };

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const updated = await patch<CompanySettings>(`/api/companies/${companyId}/settings`, settings);
      setSettings(updated);
      setSaved(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-5">
      <h2 className="text-[15px] font-semibold text-ink">Briefing & monitoring</h2>
      <p className="mt-0.5 text-xs text-faint">These drive the weekly brief and the monthly audit cadence.</p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Briefing time</label>
          <input type="time" className="input" value={settings.briefing_time} onChange={(e) => set("briefing_time", e.target.value)} />
        </div>
        <div>
          <label className="label">Time zone</label>
          <select className="input" value={settings.timezone} onChange={(e) => set("timezone", e.target.value)}>
            {TIMEZONES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Brief frequency (days)</label>
          <input type="number" min={1} max={30} className="input" value={settings.weekly_frequency_days} onChange={(e) => set("weekly_frequency_days", Number(e.target.value))} />
        </div>
        <div>
          <label className="label">Source refresh (days)</label>
          <input type="number" min={1} max={30} className="input" value={settings.source_refresh_days} onChange={(e) => set("source_refresh_days", Number(e.target.value))} />
        </div>
        <div>
          <label className="label">Monthly audit day of month</label>
          <input type="number" min={1} max={28} className="input" value={settings.monthly_audit_day} onChange={(e) => set("monthly_audit_day", Number(e.target.value))} />
        </div>
        <div>
          <label className="label">Crawl depth</label>
          <select className="input" value={settings.crawl_depth} onChange={(e) => set("crawl_depth", Number(e.target.value))}>
            {[1, 2].map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <button className="btn-primary" onClick={save} disabled={busy}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save settings
        </button>
        {saved && <span className="text-xs text-ok">Saved.</span>}
        {error && <span className="text-xs text-danger">{error}</span>}
      </div>
    </div>
  );
}
