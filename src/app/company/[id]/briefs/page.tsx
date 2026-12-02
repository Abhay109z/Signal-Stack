import Link from "next/link";
import { FileText, ShieldCheck } from "lucide-react";
import { Briefs } from "@/lib/db/repos";
import { BriefComposer } from "@/components/brief-composer";
import { Card, Chip, Empty } from "@/components/ui";
import { shortDate, timeAgo } from "@/lib/client";

export const dynamic = "force-dynamic";

export default async function BriefsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const briefs = await Briefs.list(id);

  return (
    <div className="space-y-5">
      <BriefComposer companyId={id} />

      <Card>
        <h2 className="mb-4 text-[15px] font-semibold text-ink">History</h2>
        {briefs.length === 0 ? (
          <Empty>No briefs yet. Generate one above.</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {briefs.map((b) => {
              const isAudit = b.kind === "monthly_audit";
              return (
                <li key={b.id}>
                  <Link href={`/company/${id}/briefs/${b.id}`} className="flex items-center gap-3 py-3.5 transition hover:opacity-90">
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${isAudit ? "bg-warn/10 text-warn" : "bg-brandsoft text-brand"}`}>
                      {isAudit ? <ShieldCheck size={16} /> : <FileText size={16} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-ink">{isAudit ? "Monthly source audit" : "Monday Morning Brief"}</span>
                        <Chip tone={b.trigger === "scheduled" ? "brand" : "neutral"}>{b.trigger}</Chip>
                        {b.status === "failed" && <Chip tone="danger">failed</Chip>}
                      </span>
                      <span className="mt-0.5 block text-xs text-faint">
                        {shortDate(b.period_start)} → {shortDate(b.period_end)} · generated {timeAgo(b.generated_at)}
                      </span>
                    </span>
                    {b.error && <span className="text-xs text-danger">{b.error}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
