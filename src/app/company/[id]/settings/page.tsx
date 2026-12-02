import { Audit, Companies, CrawlRuns, Runs, Uploads } from "@/lib/db/repos";
import { config, activeProvider, hasLLM } from "@/lib/config";
import { SettingsForm } from "@/components/settings-form";
import { InternalUpload } from "@/components/internal-upload";
import { Card, Chip, Empty, SectionHeading } from "@/components/ui";
import { timeAgo } from "@/lib/client";

export const dynamic = "force-dynamic";

export default async function SettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [settings, scheduleRuns, crawlRuns, findings, uploads] = await Promise.all([
    Companies.getSettings(id),
    Runs.list(id, 20),
    CrawlRuns.list(id, 25),
    Audit.list(id, 40),
    Uploads.list(id),
  ]);

  return (
    <div className="space-y-4">
      <SettingsForm companyId={id} initial={settings} />

      <InternalUpload companyId={id} />

      <Card>
        <SectionHeading title="Automation & run history" hint="Scheduled runs are logged here — failures stay visible instead of vanishing." />
        {scheduleRuns.length === 0 ? (
          <Empty>No scheduled runs yet. Trigger a brief manually or start the worker.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-[11px] uppercase tracking-wide text-faint">
                <tr>
                  <th className="pb-2 pr-4 font-medium">Job</th>
                  <th className="pb-2 pr-4 font-medium">Started</th>
                  <th className="pb-2 pr-4 font-medium">Status</th>
                  <th className="pb-2 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {scheduleRuns.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 pr-4 text-muted">{r.job.replace("_", " ")}</td>
                    <td className="py-2 pr-4 text-faint">{timeAgo(r.started_at)}</td>
                    <td className="py-2 pr-4">
                      <Chip tone={r.status === "success" ? "ok" : r.status === "failed" ? "danger" : "warn"}>{r.status}</Chip>
                    </td>
                    <td className="py-2 text-xs text-muted">{r.error || r.detail || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {crawlRuns.length > 0 && (
        <Card>
          <SectionHeading title="Recent crawls" hint="Per-source crawl outcomes, newest first." />
          <ul className="space-y-1.5 text-xs">
            {crawlRuns.slice(0, 12).map((c: any) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 text-faint">
                <Chip tone={c.status === "ok" ? "ok" : "danger"}>{c.status}</Chip>
                <span>{c.items_new} new / {c.items_found} found</span>
                {c.http_status && <span>HTTP {c.http_status}</span>}
                <span>{timeAgo(c.started_at)}</span>
                {c.error && <span className="text-danger">{c.error}</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {(findings.length > 0 || uploads.length > 0) && (
        <Card>
          <SectionHeading title="Audit findings & uploads" hint="What the monthly audit flagged, and the internal documents ingested." />
          {findings.length > 0 && (
            <ul className="mb-4 space-y-1.5">
              {findings.slice(0, 8).map((f: any) => (
                <li key={f.id} className="text-xs text-muted">
                  <Chip tone="warn">{f.finding_type.replace(/_/g, " ")}</Chip> <span className="ml-1">{f.detail}</span>
                </li>
              ))}
            </ul>
          )}
          {uploads.length > 0 && (
            <ul className="space-y-1.5">
              {uploads.slice(0, 8).map((u: any) => (
                <li key={u.id} className="flex flex-wrap items-center gap-x-3 text-xs text-faint">
                  <Chip>{u.kind}</Chip>
                  <span className="text-muted">{u.filename}</span>
                  <span>{(u.summary?.summary as string) || ""}</span>
                  <span>{timeAgo(u.uploaded_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <Card>
        <SectionHeading title="System" hint="Environment the app is running against." />
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-faint">Language model</dt>
            <dd className="mt-0.5 text-ink">{activeProvider() ?? "offline engine (rules)"}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-faint">Database</dt>
            <dd className="mt-0.5 text-ink">{config.dbDriver === "postgres" ? "Postgres" : "SQLite (local file)"}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-faint">Scheduler</dt>
            <dd className="mt-0.5 text-ink">{config.enableScheduler ? "worker enabled" : "manual / cron"}</dd>
          </div>
        </dl>
        {!hasLLM() && (
          <p className="mt-3 text-xs text-faint">
            No model key set — research, interview, analysis and briefs are handled by the built-in offline engine over the
            material actually collected. Add a key for model-written output.
          </p>
        )}
        <p className="mt-3 text-xs text-faint">
          Cadence is configured per company. The weekly job crawls approved sources and writes the brief; the monthly job audits the stack for dead links, duplicates and declining relevance.
        </p>
      </Card>
    </div>
  );
}
