import { Briefs } from "@/lib/db/repos";
import { generateWeeklyBrief, runMonthlyAudit } from "@/lib/pipeline";
import { guard, ok, fail, readId } from "@/lib/api";

export const maxDuration = 300;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const briefs = await Briefs.list(id);
    // The list view only needs metadata; the report body is fetched per-brief.
    return ok(briefs.map(({ report, ...rest }) => ({ ...rest, hasReport: Boolean(report) })));
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const body = (await req.json().catch(() => ({}))) as { kind?: string };
    const kind = body.kind ?? "weekly";

    if (kind === "audit") {
      const result = await runMonthlyAudit(id, "manual");
      return ok(result);
    }
    const result = await generateWeeklyBrief(id, "manual");
    return ok(result);
  });
}
