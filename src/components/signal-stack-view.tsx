"use client";

import { useState } from "react";
import {
  AlertTriangle, Ban, Check, Loader2, Pause, Play, Plus, RefreshCw, Trash2,
} from "lucide-react";
import { api, del, patch, post } from "@/lib/client";
import { Card, CategoryPill, Chip, Empty, SectionHeading } from "@/components/ui";
import { CATEGORIES, CATEGORY_LABEL, type Competitor, type Source, type SourceCategory } from "@/lib/types";

interface BuildResult {
  competitors: number;
  approved: number;
  pending: number;
  rejected: { name: string; url: string; reason: string; category: SourceCategory }[];
  sources: Source[];
  competitorList: Competitor[];
}

export function SignalStackView({
  companyId,
  initialSources,
  initialCompetitors,
}: {
  companyId: string;
  initialSources: Source[];
  initialCompetitors: Competitor[];
}) {
  const [sources, setSources] = useState<Source[]>(initialSources);
  const [competitors, setCompetitors] = useState<Competitor[]>(initialCompetitors);
  const [tab, setTab] = useState<SourceCategory | "all">("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rejected, setRejected] = useState<BuildResult["rejected"]>([]);
  const [reassessText, setReassessText] = useState("");
  const [reassessSummary, setReassessSummary] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  async function refresh() {
    const data = await api<{ sources: Source[]; competitors: Competitor[] }>(`/api/companies/${companyId}/stack`);
    setSources(data.sources);
    setCompetitors(data.competitors);
  }

  async function build() {
    setBusy("build");
    setError(null);
    try {
      const result = await post<BuildResult>(`/api/companies/${companyId}/stack`, { action: "build" });
      setSources(result.sources);
      setCompetitors(result.competitorList);
      setRejected(result.rejected);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function reassess() {
    if (reassessText.trim().length < 10) {
      setError("Describe what changed in a sentence or two.");
      return;
    }
    setBusy("reassess");
    setError(null);
    setReassessSummary(null);
    try {
      const result = await post<{ summary: string; applied_adds: number; applied_drops: number }>(
        `/api/companies/${companyId}/stack`,
        { action: "reassess", change: reassessText.trim() },
      );
      setReassessSummary(`${result.summary} Paused ${result.applied_drops}, added ${result.applied_adds} for review.`);
      setReassessText("");
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function monitor(ids: string[]) {
    setBusy(ids.join(","));
    setError(null);
    try {
      await post(`/api/companies/${companyId}/sources`, { action: "monitor", sourceIds: ids });
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function setStatus(source: Source, status: string) {
    setBusy(source.id);
    try {
      await patch(`/api/companies/${companyId}/sources/${source.id}`, { status });
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove(source: Source) {
    setBusy(source.id);
    try {
      await del(`/api/companies/${companyId}/sources/${source.id}`);
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // Keep one source from a suspected-duplicate group and drop the rest.
  async function keepOnly(group: Source[], keep: Source) {
    setBusy("duplicates");
    setError(null);
    try {
      for (const s of group) {
        if (s.id !== keep.id) await del(`/api/companies/${companyId}/sources/${s.id}`);
      }
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const visible = tab === "all" ? sources : sources.filter((s) => s.category === tab);
  const dupGroups = findDuplicateGroups(sources);
  const counts = CATEGORIES.map((c) => ({
    category: c,
    total: sources.filter((s) => s.category === c).length,
    approved: sources.filter((s) => s.category === c && s.status === "approved").length,
    pending: sources.filter((s) => s.category === c && s.status === "pending").length,
  }));
  const approvedCount = sources.filter((s) => s.status === "approved").length;

  return (
    <div className="space-y-5">
      {/* controls */}
      <Card>
        <SectionHeading
          title="Signal Stack"
          hint="Four intelligence categories. Every source carries a reason for being monitored — discovered sources are fetched and verified before they land here."
        />
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-primary" onClick={build} disabled={busy !== null}>
            {busy === "build" ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            {sources.length ? "Rebuild stack" : "Build signal stack"}
          </button>
          <button className="btn-soft" onClick={() => monitor(sources.filter((s) => s.status === "approved").map((s) => s.id))} disabled={busy !== null || !approvedCount}>
            {busy && busy.includes(",") ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
            Check approved sources now
          </button>
          <button className="btn-ghost" onClick={() => setShowAdd((v) => !v)} disabled={busy !== null}>
            <Plus size={14} /> Add source
          </button>
          <span className="ml-auto text-xs text-faint">{approvedCount} approved · {sources.length} total</span>
        </div>
        {error && <p className="mt-3 text-xs text-danger">{error}</p>}
        {showAdd && <AddSourceForm companyId={companyId} onAdded={refresh} />}
      </Card>

      {/* category counts */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {counts.map((c) => (
          <button
            key={c.category}
            onClick={() => setTab(tab === c.category ? "all" : c.category)}
            className={`card p-4 text-left transition ${tab === c.category ? "border-brand" : "hover:border-faint"}`}
          >
            <div className="text-[11px] font-medium uppercase tracking-wide text-faint">{CATEGORY_LABEL[c.category]}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-ink">{c.approved}</div>
            <div className="mt-0.5 text-[11px] text-faint">
              {c.approved} approved{c.pending ? ` · ${c.pending} to review` : ""}
            </div>
          </button>
        ))}
      </div>

      {/* rejected transparency */}
      {rejected.length > 0 && (
        <Card className="border-warn/30">
          <SectionHeading title="Proposed but unreachable" hint="Kept as pending for manual review — nothing is trusted on the model's word alone." />
          <ul className="space-y-1 text-xs text-muted">
            {rejected.slice(0, 8).map((r, i) => (
              <li key={i}>
                <span className="text-faint">{r.name}</span> — {r.reason}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* duplicate sources */}
      {dupGroups.length > 0 && (
        <Card className="border-warn/30">
          <SectionHeading
            title="Possible duplicates"
            hint="These sources share a host and a near-identical name. Keep the one you trust and drop the rest."
          />
          <div className="space-y-3">
            {dupGroups.map((group, i) => (
              <div key={i} className="rounded-xl border border-line p-3.5">
                {group.map((s) => (
                  <div key={s.id} className="flex flex-wrap items-center gap-2 py-1">
                    <span className="min-w-0 flex-1 truncate text-sm text-ink">{s.name}</span>
                    <a href={s.url} target="_blank" rel="noreferrer" className="link max-w-[240px] truncate text-[11px]">{s.url}</a>
                    <StatusChip status={s.status} />
                    <button
                      className="btn-ghost text-[11px]"
                      onClick={() => keepOnly(group, s)}
                      disabled={busy === "duplicates"}
                    >
                      {busy === "duplicates" ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Keep this, drop the rest
                    </button>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* competitors */}
      <Card>
        <SectionHeading title="Competitors & substitutes" hint={`${competitors.length} identified`} />
        {competitors.length === 0 ? (
          <Empty>No competitors yet — build the stack to populate them.</Empty>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {competitors.map((c) => (
              <div key={c.id} className="rounded-xl border border-line p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-ink">{c.name}</span>
                  {c.kind && <Chip>{c.kind}</Chip>}
                </div>
                {c.positioning && <p className="mt-1.5 text-xs text-muted">{c.positioning}</p>}
                {c.why_relevant && <p className="mt-1.5 text-xs text-faint"><span className="text-muted">Why:</span> {c.why_relevant}</p>}
                {c.watch_for && <p className="mt-1 text-xs text-faint"><span className="text-warn">Watch:</span> {c.watch_for}</p>}
                {c.website && (
                  <a href={c.website} target="_blank" rel="noreferrer" className="link mt-2 inline-block text-[11px]">
                    {c.website.replace(/^https?:\/\//, "")}
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* reassessment */}
      <Card>
        <SectionHeading
          title="Business context changed?"
          hint="Describe the shift and the system re-scores every source, pausing what no longer earns its place."
        />
        <textarea
          className="input min-h-[70px] resize-y"
          placeholder="e.g. We're pivoting from B2C test-prep to B2B university admissions partnerships."
          value={reassessText}
          onChange={(e) => setReassessText(e.target.value)}
        />
        <button className="btn-soft mt-3" onClick={reassess} disabled={busy !== null}>
          {busy === "reassess" ? <Loader2 size={14} className="animate-spin" /> : <AlertTriangle size={14} />} Reassess sources
        </button>
        {reassessSummary && <p className="mt-3 text-sm text-muted">{reassessSummary}</p>}
      </Card>

      {/* source manager */}
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold text-ink">Source Manager</h2>
          <div className="flex flex-wrap gap-1">
            <TabButton active={tab === "all"} onClick={() => setTab("all")}>All</TabButton>
            {CATEGORIES.map((c) => (
              <TabButton key={c} active={tab === c} onClick={() => setTab(c)}>{CATEGORY_LABEL[c]}</TabButton>
            ))}
          </div>
        </div>

        {visible.length === 0 ? (
          <Empty>No sources in this view.</Empty>
        ) : (
          <div className="divide-y divide-line">
            {visible.map((s) => (
              <div key={s.id} className="flex flex-wrap items-start gap-3 py-3.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-ink">{s.name}</span>
                    <CategoryPill category={s.category} />
                    <StatusChip status={s.status} />
                    <HealthChip health={s.health} />
                    {s.discovery_method === "manual" && <Chip>manual</Chip>}
                  </div>
                  <p className="mt-1 text-xs text-muted">{s.reason}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-faint">
                    <a href={s.url} target="_blank" rel="noreferrer" className="link max-w-[320px] truncate">{s.url}</a>
                    <span>specificity {s.specificity}/5</span>
                    <span>credibility {s.credibility}/5</span>
                    {s.items_seen > 0 && <span>{s.items_seen} items seen</span>}
                    {s.last_error && <span className="text-warn">last error: {s.last_error}</span>}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {s.status !== "approved" && (
                    <IconBtn title="Approve" onClick={() => setStatus(s, "approved")} busy={busy === s.id}><Check size={14} /></IconBtn>
                  )}
                  {s.status === "approved" && (
                    <IconBtn title="Pause" onClick={() => setStatus(s, "paused")} busy={busy === s.id}><Pause size={14} /></IconBtn>
                  )}
                  <IconBtn title="Check now" onClick={() => monitor([s.id])} busy={busy === s.id}><Play size={14} /></IconBtn>
                  {s.status !== "rejected" && (
                    <IconBtn title="Reject" onClick={() => setStatus(s, "rejected")} busy={busy === s.id}><Ban size={14} /></IconBtn>
                  )}
                  <IconBtn title="Remove" onClick={() => remove(s)} busy={busy === s.id} danger><Trash2 size={14} /></IconBtn>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

// Mirrors the monthly audit's duplicate rule: same host + a near-identical name.
function findDuplicateGroups(sources: Source[]): Source[][] {
  const byKey = new Map<string, Source[]>();
  for (const s of sources) {
    if (s.status === "rejected") continue;
    let host = s.url;
    try {
      host = new URL(s.url).hostname.replace(/^www\./, "");
    } catch {
      /* keep the raw string */
    }
    const key = `${host}|${s.name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 18)}`;
    byKey.set(key, [...(byKey.get(key) ?? []), s]);
  }
  return [...byKey.values()].filter((g) => g.length > 1);
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${active ? "bg-brandsoft text-brand" : "text-faint hover:text-muted"}`}
    >
      {children}
    </button>
  );
}

function IconBtn({ children, title, onClick, busy, danger }: { children: React.ReactNode; title: string; onClick: () => void; busy?: boolean; danger?: boolean }) {
  return (
    <button
      title={title}
      onClick={onClick}
      disabled={busy}
      className={`grid h-8 w-8 place-items-center rounded-lg border border-line transition hover:border-faint disabled:opacity-50 ${danger ? "text-danger" : "text-muted"}`}
    >
      {busy ? <Loader2 size={14} className="animate-spin" /> : children}
    </button>
  );
}

function StatusChip({ status }: { status: Source["status"] }) {
  const tone: Record<string, "ok" | "warn" | "danger" | "neutral"> = {
    approved: "ok",
    pending: "warn",
    paused: "neutral",
    rejected: "danger",
    dead: "danger",
  };
  return <Chip tone={tone[status] ?? "neutral"}>{status}</Chip>;
}

function HealthChip({ health }: { health: Source["health"] }) {
  if (health === "healthy") return <Chip tone="ok">healthy</Chip>;
  if (health === "flaky") return <Chip tone="warn">flaky</Chip>;
  if (health === "dead") return <Chip tone="danger">dead</Chip>;
  return null;
}

function AddSourceForm({ companyId, onAdded }: { companyId: string; onAdded: () => void }) {
  const [form, setForm] = useState({ name: "", url: "", category: "market" as SourceCategory, type: "html", reason: "", specificity: 3, credibility: 3 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      await post(`/api/companies/${companyId}/sources`, form);
      setForm({ name: "", url: "", category: "market", type: "html", reason: "", specificity: 3, credibility: 3 });
      onAdded();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-line bg-elevated/50 p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label">Name</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
        <div><label className="label">URL</label><input className="input" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} /></div>
        <div>
          <label className="label">Category</label>
          <select className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as SourceCategory })}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Type</label>
          <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            {["rss", "news", "html", "forum", "review", "regulatory"].map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className="sm:col-span-2"><label className="label">Reason for monitoring</label><input className="input" placeholder="Why this source matters to this company" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></div>
      </div>
      <button className="btn-primary mt-3" onClick={add} disabled={busy || !form.name || !form.url}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add source
      </button>
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
    </div>
  );
}
