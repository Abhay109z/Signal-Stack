"use client";

import { useState } from "react";
import { Check, Loader2, Pencil, X } from "lucide-react";
import { patch } from "@/lib/client";
import { Bullets, Card, SectionHeading } from "@/components/ui";
import type { CompanyProfile } from "@/lib/types";

const TEXT_FIELDS: { key: keyof CompanyProfile; label: string; placeholder: string }[] = [
  { key: "one_liner", label: "One-liner", placeholder: "What the company does, in one sentence" },
  { key: "business_model", label: "Business model", placeholder: "How it makes money" },
  { key: "positioning", label: "Positioning", placeholder: "How it differentiates" },
  { key: "geography", label: "Geography", placeholder: "Where it operates" },
];

const ARRAY_FIELDS: { key: keyof CompanyProfile; label: string; hint: string }[] = [
  { key: "products", label: "Products & services", hint: "One per line" },
  { key: "customer_segments", label: "Customer segments", hint: "One per line" },
  { key: "revenue_streams", label: "Revenue streams", hint: "One per line" },
  { key: "competitors", label: "Competitors & substitutes", hint: "One per line" },
  { key: "growth_priorities", label: "Growth priorities (6–12 months)", hint: "One per line" },
  { key: "key_risks", label: "Key risks", hint: "One per line" },
  { key: "decision_goals", label: "Decisions this system should inform", hint: "One per line" },
];

type Draft = Record<string, string>;

function toDraft(p: CompanyProfile): Draft {
  const d: Draft = {};
  for (const f of TEXT_FIELDS) d[f.key as string] = (p[f.key] as string) || "";
  for (const f of ARRAY_FIELDS) d[f.key as string] = ((p[f.key] as string[]) || []).join("\n");
  for (const f of ["verified_facts", "assumptions"] as const) d[f] = (p[f] || []).join("\n");
  return d;
}

export function ProfileEditor({ companyId, profile }: { companyId: string; profile: CompanyProfile | null }) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<CompanyProfile | null>(profile);
  const [draft, setDraft] = useState<Draft>(() => (profile ? toDraft(profile) : {}));

  if (!current) {
    return (
      <Card>
        <SectionHeading title="No profile yet" hint="Run the initial research, then complete the interview." />
        <p className="text-sm text-muted">
          This company was added but no profile could be built. Check the website URL, make sure a model key is
          configured, and re-run research by completing the interview.
        </p>
      </Card>
    );
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {};
      for (const f of TEXT_FIELDS) body[f.key as string] = draft[f.key as string];
      for (const f of [...ARRAY_FIELDS.map((a) => a.key), "verified_facts", "assumptions"] as const) {
        body[f as string] = (draft[f as string] || "").split("\n").map((x) => x.trim()).filter(Boolean);
      }
      const updated = await patch<CompanyProfile>(`/api/companies/${companyId}/profile`, body);
      setCurrent(updated);
      setDraft(toDraft(updated));
      setEditing(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const set = (k: string, v: string) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <SectionHeading title="Company intelligence profile" hint="What we know, and how confident we are." />
        {editing ? (
          <div className="flex gap-2">
            <button className="btn-ghost" onClick={() => { setDraft(toDraft(current)); setEditing(false); }}>
              <X size={14} /> Cancel
            </button>
            <button className="btn-primary" onClick={save} disabled={saving}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save
            </button>
          </div>
        ) : (
          <button className="btn-soft" onClick={() => setEditing(true)}>
            <Pencil size={14} /> Edit
          </button>
        )}
      </div>

      {error && <p className="text-xs text-danger">{error}</p>}

      {/* Evidence discipline: facts the source states vs our inferences. */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionHeading title="Verified facts" hint="Stated explicitly in the company's own material." />
          {editing ? (
            <Textarea value={draft.verified_facts} onChange={(v) => set("verified_facts", v)} rows={5} />
          ) : (
            <Bullets items={current.verified_facts} />
          )}
        </Card>
        <Card>
          <SectionHeading title="Working assumptions" hint="Inferences that the material does not confirm." />
          {editing ? (
            <Textarea value={draft.assumptions} onChange={(v) => set("assumptions", v)} rows={5} />
          ) : (
            <Bullets items={current.assumptions} />
          )}
        </Card>
      </div>

      <Card>
        <SectionHeading title="Positioning" />
        {editing ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {TEXT_FIELDS.map((f) => (
              <div key={f.key as string}>
                <label className="label">{f.label}</label>
                <input className="input" placeholder={f.placeholder} value={draft[f.key as string] || ""} onChange={(e) => set(f.key as string, e.target.value)} />
              </div>
            ))}
          </div>
        ) : (
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {TEXT_FIELDS.map((f) => (
              <div key={f.key as string}>
                <dt className="text-[11px] font-medium uppercase tracking-wide text-faint">{f.label}</dt>
                <dd className="mt-0.5 text-sm text-ink">{(current[f.key] as string) || <span className="text-faint">—</span>}</dd>
              </div>
            ))}
          </dl>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {ARRAY_FIELDS.map((f) => (
          <Card key={f.key as string}>
            <SectionHeading title={f.label} hint={editing ? f.hint : undefined} />
            {editing ? (
              <Textarea value={draft[f.key as string]} onChange={(v) => set(f.key as string, v)} rows={4} />
            ) : (
              <Bullets items={(current[f.key] as string[]) || []} />
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}

function Textarea({ value, onChange, rows = 4 }: { value?: string; onChange: (v: string) => void; rows?: number }) {
  return <textarea className="input resize-y font-mono text-xs leading-relaxed" rows={rows} value={value || ""} onChange={(e) => onChange(e.target.value)} />;
}
