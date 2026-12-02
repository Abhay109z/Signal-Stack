import { config } from "@/lib/config";
import { runMonthlyForCompany, runMonthlyAll, type JobOutcome } from "@/lib/schedule";
import { ok, fail } from "@/lib/api";

export const maxDuration = 300;

/** Monthly Signal Stack audit job — same auth model as the weekly route. */
async function run(req: Request) {
  const url = new URL(req.url);
  const secret = config.cronSecret;
  if (secret) {
    const provided = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || url.searchParams.get("secret");
    if (provided !== secret) return fail("Unauthorized", 401);
  }

  const companyId = url.searchParams.get("companyId");
  const outcomes: JobOutcome[] = companyId ? [await runMonthlyForCompany(companyId, "scheduled")] : await runMonthlyAll("scheduled");
  return ok({ job: "monthly_audit", ran: outcomes.length, outcomes });
}

export const GET = run;
export const POST = run;
