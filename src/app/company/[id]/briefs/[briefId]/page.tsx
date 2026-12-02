import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, ExternalLink } from "lucide-react";
import { Actions, Briefs } from "@/lib/db/repos";
import { ActionTracker } from "@/components/action-tracker";
import { Card, Chip } from "@/components/ui";
import { shortDate } from "@/lib/client";
import type { BriefReport } from "@/lib/types";

export const dynamic = "force-dynamic";

interface AuditReport {
  dead: number;
  inactive: number;
  duplicates: number;
  suggestedAdds: number;
  findings: { finding_type: string; detail: string; recommendation?: string }[];
}

export default async function BriefDetailPage({ params }: { params: Promise<{ id: string; briefId: string }> }) {
  const { id, briefId } = await params;
  const brief = await Briefs.get(briefId);
  if (!brief || brief.company_id !== id) notFound();

  let report: BriefReport | AuditReport | null = null;
  try {
    report = JSON.parse(brief.report);
  } catch {
    report = null;
  }

  const actions = await Actions.list(id);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={`/company/${id}/briefs`} className="inline-flex items-center gap-1 text-xs text-faint hover:text-muted">
          <ArrowLeft size={13} /> All briefs
        </Link>
        <a href={`/api/briefs/${briefId}/export`} className="btn-soft">
          <Download size={14} /> Export for email
        </a>
      </div>

      {brief.kind === "monthly_audit" ? (
        <AuditView report={report as AuditReport | null} markdown={brief.markdown} />
      ) : (
        <WeeklyView report={report as BriefReport | null} companyId={id} />
      )}

      {brief.kind === "weekly" && (
        <Card>
          <h2 className="mb-3 text-[15px] font-semibold text-ink">Action tracking</h2>
          <ActionTracker companyId={id} initial={actions} />
        </Card>
      )}
    </div>
  );
}

function WeeklyView({ report, companyId }: { report: BriefReport | null; companyId: string }) {
  if (!report) {
    return (
      <Card>
        <p className="text-sm text-danger">This brief could not be rendered. Its stored report may be invalid.</p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-ink">Monday Morning Brief — {report.company}</h1>
            <p className="mt-0.5 text-xs text-faint">
              Period {shortDate(report.period.start)} → {shortDate(report.period.end)} · generated {shortDate(report.period.generated)}
            </p>
          </div>
          {report.empty_categories.length > 0 && (
            <Chip tone="warn">{report.empty_categories.length} categories empty this period</Chip>
          )}
        </div>
      </Card>

      <Section title="Executive summary" hint="The five developments leadership should know.">
        {report.executive_summary.length === 0 ? (
          <Empty>No material developments were collected this period.</Empty>
        ) : (
          <ol className="space-y-3">
            {report.executive_summary.map((e, i) => (
              <li key={i} className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-brandsoft text-xs font-semibold text-brand">{i + 1}</span>
                <div>
                  <p className="text-sm font-medium text-ink">{e.headline}</p>
                  <p className="text-sm text-muted">{e.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <BulletSection title="Customer signals" items={report.customer_signals} empty={report.empty_categories.includes("customers")} />
      <BulletSection title="Competitor intelligence" items={report.competitor_intelligence} empty={report.empty_categories.includes("competitors")} />
      <BulletSection title="Market intelligence" items={report.market_intelligence} empty={report.empty_categories.includes("market")} />
      <BulletSection title="Internal business intelligence" items={report.internal_intelligence} empty={report.empty_categories.includes("internal")} />

      <Section title="Opportunities identified">
        {report.opportunities.length === 0 ? (
          <Empty>No opportunities met the evidence bar this period.</Empty>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {report.opportunities.map((o, i) => (
              <div key={i} className="rounded-xl border border-line p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-ink">{o.title}</span>
                  <Chip tone={o.priority === "high" ? "ok" : "neutral"}>{o.priority}</Chip>
                </div>
                <p className="mt-1.5 text-xs text-muted"><span className="text-faint">Evidence:</span> {o.evidence}</p>
                <p className="mt-1 text-xs text-muted"><span className="text-faint">Impact:</span> {o.impact}</p>
                <p className="mt-1 text-xs text-muted"><span className="text-faint">Next step:</span> {o.next_step}</p>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title="Risks & threats">
        {report.risks.length === 0 ? (
          <Empty>No material risks surfaced this period.</Empty>
        ) : (
          <ul className="space-y-2.5">
            {report.risks.map((r, i) => (
              <li key={i} className="rounded-xl border border-danger/20 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-ink">{r.title}</span>
                  <Chip tone={r.urgency === "high" ? "danger" : "warn"}>{r.urgency}</Chip>
                </div>
                <p className="mt-1.5 text-xs text-muted"><span className="text-faint">Impact:</span> {r.impact}</p>
                <p className="mt-1 text-xs text-muted"><span className="text-faint">Evidence:</span> {r.evidence}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Recommended actions this week">
        {report.recommended_actions.length === 0 ? (
          <Empty>No actions recommended.</Empty>
        ) : (
          <ol className="space-y-2.5">
            {report.recommended_actions.map((a, i) => (
              <li key={i} className="flex gap-3 rounded-xl border border-line p-3.5">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-elevated text-xs font-semibold text-muted">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-ink">{a.title}</span>
                    <Chip tone={a.priority === "high" ? "ok" : "neutral"}>{a.priority}</Chip>
                    <Chip>owner: {a.owner}</Chip>
                  </div>
                  <p className="mt-1 text-xs text-muted">{a.reason}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <BulletSection title="What we should watch" items={report.watchlist} />

      <Section title="Source appendix" hint="Original source, link, publication date and the evidence snippet.">
        {report.source_appendix.length === 0 ? (
          <Empty>No sources cited this period.</Empty>
        ) : (
          <ol className="space-y-2.5">
            {report.source_appendix.map((s, i) => (
              <li key={i} className="rounded-xl border border-line p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-ink">{s.headline}</span>
                  {s.verified ? <Chip tone="ok">verified</Chip> : <Chip tone="warn">interpretation</Chip>}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-faint">
                  <span>{s.source_name}</span>
                  {s.source_url && <a href={s.source_url} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1">link <ExternalLink size={10} /></a>}
                  <span>published {shortDate(s.published_at)}</span>
                </div>
                <p className="mt-1.5 text-xs text-muted">{s.evidence}</p>
              </li>
            ))}
          </ol>
        )}
      </Section>

      {report.limitations.length > 0 && (
        <Section title="Limitations & coverage gaps">
          <ul className="space-y-1.5">
            {report.limitations.map((l, i) => (
              <li key={i} className="text-xs text-faint">• {l}</li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

function AuditView({ report, markdown }: { report: AuditReport | null; markdown: string | null }) {
  if (!report) {
    return (
      <Card>
        <pre className="whitespace-pre-wrap text-xs text-muted">{markdown || "No audit content."}</pre>
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      <Card>
        <h1 className="text-xl font-semibold tracking-tight text-ink">Monthly Signal Stack Audit</h1>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Metric label="Dead sources" value={report.dead} />
          <Metric label="Inactive (>30d)" value={report.inactive} />
          <Metric label="Duplicates" value={report.duplicates} />
          <Metric label="Suggested adds" value={report.suggestedAdds} />
        </div>
      </Card>
      <Section title="Findings">
        {report.findings.length === 0 ? (
          <Empty>The stack is healthy — nothing to action this month.</Empty>
        ) : (
          <ul className="space-y-2.5">
            {report.findings.map((f, i) => (
              <li key={i} className="rounded-xl border border-line p-3.5">
                <Chip tone="warn">{f.finding_type.replace(/_/g, " ")}</Chip>
                <p className="mt-1.5 text-sm text-muted">{f.detail}</p>
                {f.recommendation && <p className="mt-1 text-xs text-brand">→ {f.recommendation}</p>}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-line px-3.5 py-3">
      <div className="text-[11px] uppercase tracking-wide text-faint">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-ink">{value}</div>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <Card>
      <div className="mb-3">
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-faint">{hint}</p>}
      </div>
      {children}
    </Card>
  );
}

function BulletSection({ title, items, empty }: { title: string; items: string[]; empty?: boolean }) {
  return (
    <Section title={title}>
      {empty || items.length === 0 ? (
        <p className="text-sm text-faint">No meaningful developments in this category this period.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((t, i) => (
            <li key={i} className="flex gap-2.5 text-sm leading-relaxed text-muted">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-faint" />
              <span>{t}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-faint">{children}</p>;
}
