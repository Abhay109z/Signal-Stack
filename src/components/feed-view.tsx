"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ExternalLink, Filter, Loader2, RefreshCw, Search } from "lucide-react";
import { api } from "@/lib/client";
import { Card, CategoryPill, Chip, Empty, ImpactTag, Score, ScoreBreakdown } from "@/components/ui";
import { CATEGORIES, CATEGORY_LABEL, type Signal, type SourceCategory } from "@/lib/types";

type FeedSignal = Signal & { evidence: string | null };

type CompetitorRef = { id: string; name: string };

const DIM_LABELS: Record<string, string> = {
  relevance: "Relevance",
  business_impact: "Business impact",
  urgency: "Urgency",
  credibility: "Source credibility",
  recency: "Recency",
  novelty: "Novelty",
};

export function FeedView({
  companyId,
  initialSignals,
  competitors = [],
}: {
  companyId: string;
  initialSignals: FeedSignal[];
  competitors?: CompetitorRef[];
}) {
  const [signals, setSignals] = useState<FeedSignal[]>(initialSignals);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [category, setCategory] = useState<SourceCategory | "all">("all");
  const [impact, setImpact] = useState<"all" | "opportunity" | "threat" | "neutral">("all");
  const [verified, setVerified] = useState<"all" | "verified" | "interpretation">("all");
  const [minScore, setMinScore] = useState(0);
  const [source, setSource] = useState("all");
  const [competitor, setCompetitor] = useState("all");
  const [days, setDays] = useState(0);
  const [query, setQuery] = useState("");

  const sources = useMemo(
    () => Array.from(new Set(signals.map((s) => s.source_name).filter(Boolean) as string[])).sort(),
    [signals],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const cutoff = days ? Date.now() - days * 86_400_000 : 0;
    const competitorName = competitor === "all" ? null : competitor.toLowerCase();
    return signals.filter((s) => {
      if (category !== "all" && s.category !== category) return false;
      if (impact !== "all" && s.impact_type !== impact) return false;
      if (verified === "verified" && s.verified !== 1) return false;
      if (verified === "interpretation" && s.verified !== 0) return false;
      if (minScore && s.score < minScore) return false;
      if (source !== "all" && s.source_name !== source) return false;
      if (competitorName) {
        const blob = `${s.headline} ${s.what_happened} ${s.source_name ?? ""} ${s.why_it_matters}`.toLowerCase();
        if (!blob.includes(competitorName)) return false;
      }
      if (cutoff) {
        const t = Date.parse(s.occurred_at || s.created_at);
        if (!Number.isNaN(t) && t < cutoff) return false;
      }
      if (q) {
        const hay = `${s.headline} ${s.what_happened} ${s.why_it_matters} ${s.source_name ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [signals, category, impact, verified, minScore, source, competitor, days, query]);

  async function run(path: string, label: string) {
    setBusy(label);
    setError(null);
    try {
      await api(path, { method: "POST" });
      const fresh = await api<FeedSignal[]>(`/api/companies/${companyId}/feed`);
      setSignals(fresh);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-primary" onClick={() => run(`/api/companies/${companyId}/collect`, "collect")} disabled={busy !== null}>
            {busy === "collect" ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            Monitor now
          </button>
          <button className="btn-soft" onClick={() => run(`/api/companies/${companyId}/analyze`, "analyze")} disabled={busy !== null}>
            {busy === "analyze" ? <Loader2 size={14} className="animate-spin" /> : <Filter size={14} />}
            Analyse new items
          </button>
          <span className="ml-auto text-xs text-faint">{filtered.length} of {signals.length} signals</span>
        </div>
        {error && <p className="mt-3 text-xs text-danger">{error}</p>}
        {busy === "collect" && <p className="mt-2 text-xs text-faint">Crawling approved sources and analysing — this can take a minute.</p>}
      </Card>

      {/* filters */}
      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select label="Category" value={category} onChange={(v) => setCategory(v as any)} options={[["all", "All"], ...CATEGORIES.map((c) => [c, CATEGORY_LABEL[c]] as [string, string])]} />
          <Select label="Impact" value={impact} onChange={(v) => setImpact(v as any)} options={[["all", "All"], ["opportunity", "Opportunity"], ["threat", "Threat"], ["neutral", "Neutral"]]} />
          <Select label="Verification" value={verified} onChange={(v) => setVerified(v as any)} options={[["all", "All"], ["verified", "Verified"], ["interpretation", "Interpretation"]]} />
          <Select label="Source" value={source} onChange={setSource} options={[["all", "All sources"], ...sources.map((s) => [s, s] as [string, string])]} />
          {competitors.length > 0 && (
            <Select
              label="Competitor"
              value={competitor}
              onChange={setCompetitor}
              options={[["all", "All competitors"], ...competitors.map((c) => [c.name, c.name] as [string, string])]}
            />
          )}
          <Select label="Published" value={String(days)} onChange={(v) => setDays(Number(v))} options={[["0", "Any time"], ["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"]]} />
          <div>
            <label className="label">Min score</label>
            <input type="range" min={0} max={90} step={5} value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} className="w-full accent-brand" />
            <span className="text-[11px] text-faint">≥ {minScore}</span>
          </div>
        </div>
        <div className="relative mt-3">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <input className="input pl-9" placeholder="Search headlines, evidence, sources…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </Card>

      {filtered.length === 0 ? (
        <Empty>{signals.length ? "No signals match these filters." : "No intelligence collected yet. Build the stack, then monitor."}</Empty>
      ) : (
        <div className="space-y-3">
          {filtered.map((s) => <SignalRow key={s.id} signal={s} />)}
        </div>
      )}
    </div>
  );
}

function SignalRow({ signal: s }: { signal: FeedSignal }) {
  const [open, setOpen] = useState(false);
  const dims = [
    { label: DIM_LABELS.relevance, value: s.relevance },
    { label: DIM_LABELS.business_impact, value: s.business_impact },
    { label: DIM_LABELS.urgency, value: s.urgency },
    { label: DIM_LABELS.credibility, value: s.credibility },
    { label: DIM_LABELS.recency, value: s.recency },
    { label: DIM_LABELS.novelty, value: s.novelty },
  ];

  return (
    <Card className="transition hover:border-faint">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <CategoryPill category={s.category} />
          <ImpactTag impact={s.impact_type} />
          {s.verified === 1 ? <Chip tone="ok">verified</Chip> : <Chip tone="warn">interpretation</Chip>}
          <Chip>{s.business_area}</Chip>
        </div>
        <Score score={s.score} />
      </div>

      <h3 className="mt-3 text-[15px] font-medium leading-snug text-ink">{s.headline}</h3>
      <p className="mt-1 text-sm leading-relaxed text-muted">{s.what_happened}</p>

      {s.why_it_matters && (
        <p className="mt-2 text-sm leading-relaxed text-muted">
          <span className="font-medium text-ink">Why it matters: </span>{s.why_it_matters}
        </p>
      )}

      {s.source_url && (
        <a href={s.source_url} target="_blank" rel="noreferrer" className="link mt-2 inline-flex items-center gap-1 text-xs">
          {s.source_name} <ExternalLink size={11} />
        </a>
      )}

      <button onClick={() => setOpen((v) => !v)} className="mt-3 flex items-center gap-1 text-xs text-faint hover:text-muted">
        <ChevronDown size={13} className={`transition ${open ? "rotate-180" : ""}`} />
        {open ? "Hide detail" : "Evidence & ranking"}
      </button>

      {open && (
        <div className="mt-3 space-y-3 rounded-xl border border-line bg-elevated/40 p-4">
          {s.evidence && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-faint">Evidence (from the source)</div>
              <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-muted">{s.evidence}</p>
            </div>
          )}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-faint">Why this scored {Math.round(s.score)}</div>
            <div className="mt-2"><ScoreBreakdown dims={dims} /></div>
          </div>
          {s.recommendation && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-faint">Suggested action</div>
              <p className="mt-1 text-xs text-muted">{s.recommendation}</p>
            </div>
          )}
          {s.interpretation && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-warn">Our interpretation (not verified)</div>
              <p className="mt-1 text-xs text-muted">{s.interpretation}</p>
            </div>
          )}
          {s.verification_note && (
            <div className="text-[11px] text-faint">Verification: {s.verification_note}</div>
          )}
        </div>
      )}
    </Card>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div>
      <label className="label">{label}</label>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}
