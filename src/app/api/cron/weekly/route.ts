import { config } from "@/lib/config";
import { runWeeklyForCompany, runWeeklyAll, type JobOutcome } from "@/lib/schedule";
import { ok, fail } from "@/lib/api";

export const maxDuration = 300;

/**
 * Weekly intelligence job. Point a scheduler (Vercel Cron, GitHub Actions or
 * the local worker) at this URL. With CRON_SECRET set, callers must present it.
 */
async function run(req: Request) {
  const url = new URL(req.url);
  const secret = config.cronSecret;
  if (secret) {
    const provided = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || url.searchParams.get("secret");
    if (provided !== secret) return fail("Unauthorized", 401);
  }

  const companyId = url.searchParams.get("companyId");
  const outcomes: JobOutcome[] = companyId ? [await runWeeklyForCompany(companyId, "scheduled")] : await runWeeklyAll("scheduled");
  return ok({ job: "weekly_brief", ran: outcomes.length, outcomes });
}

export const GET = run;
export const POST = run;
