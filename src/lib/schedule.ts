import { Companies, Runs } from "@/lib/db/repos";
import { generateWeeklyBrief, runCollection, runMonthlyAudit } from "@/lib/pipeline";
import type { ScheduleRun } from "@/lib/types";

/**
 * Scheduled jobs, kept deliberately small and observable.
 *
 * Each entry point writes a `schedule_runs` row before it starts and updates it
 * when it finishes, so a failed Saturday-night crawl is visible in the
 * dashboard instead of silently disappearing. The same functions back the cron
 * routes and the local worker.
 */

export interface JobOutcome {
  companyId: string;
  company: string;
  ok: boolean;
  detail: string;
  error?: string;
}

async function tracked(
  job: ScheduleRun["job"],
  companyId: string,
  plannedFor: string | null,
  work: () => Promise<string>,
): Promise<JobOutcome> {
  const name = (await Companies.get(companyId))?.name ?? companyId;
  const runId = await Runs.start(job, companyId, plannedFor);
  try {
    const detail = await work();
    await Runs.finish(runId, "success", detail);
    return { companyId, company: name, ok: true, detail };
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown error";
    await Runs.finish(runId, "failed", undefined, message);
    return { companyId, company: name, ok: false, detail: "failed", error: message };
  }
}

/** Weekly: refresh sources, analyse the new material, write the brief. */
export async function runWeeklyForCompany(companyId: string, trigger: "manual" | "scheduled" = "scheduled"): Promise<JobOutcome> {
  return tracked("weekly_brief", companyId, null, async () => {
    const collected = await runCollection(companyId);
    const brief = await generateWeeklyBrief(companyId, trigger);
    return `crawled ${collected.monitored} sources, ${collected.items} new items, ${collected.signals} signals, brief ${brief.briefId.slice(-8)}`;
  });
}

/** Monthly: audit the stack and produce the health report. */
export async function runMonthlyForCompany(companyId: string, trigger: "manual" | "scheduled" = "scheduled"): Promise<JobOutcome> {
  return tracked("monthly_audit", companyId, null, async () => {
    const audit = await runMonthlyAudit(companyId, trigger);
    return `checked stack: ${audit.dead} dead, ${audit.inactive} inactive, ${audit.duplicates} duplicate, ${audit.suggestedAdds} additions suggested`;
  });
}

export async function runWeeklyAll(trigger: "manual" | "scheduled" = "scheduled"): Promise<JobOutcome[]> {
  const companies = await Companies.list();
  const results: JobOutcome[] = [];
  for (const c of companies) results.push(await runWeeklyForCompany(c.id, trigger));
  return results;
}

export async function runMonthlyAll(trigger: "manual" | "scheduled" = "scheduled"): Promise<JobOutcome[]> {
  const companies = await Companies.list();
  const results: JobOutcome[] = [];
  for (const c of companies) results.push(await runMonthlyForCompany(c.id, trigger));
  return results;
}

/**
 * Decide whether a company is "due" for a job given its settings. The worker
 * polls this rather than holding timers, so a missed window self-heals.
 */
export async function dueJobs(companyId: string, now = new Date()): Promise<Array<"weekly_brief" | "monthly_audit">> {
  const settings = await Companies.getSettings(companyId);
  const due: Array<"weekly_brief" | "monthly_audit"> = [];

  const lastWeekly = await Runs.lastOf("weekly_brief", companyId);
  const weeklyDays = Math.max(1, settings.weekly_frequency_days || 7);
  const weeklyDue = !lastWeekly || daysSince(lastWeekly.started_at, now) >= weeklyDays;
  if (weeklyDue) due.push("weekly_brief");

  const lastMonthly = await Runs.lastOf("monthly_audit", companyId);
  const monthlyDue = !lastMonthly || monthsSince(lastMonthly.started_at, now) >= 1;
  if (monthlyDue) due.push("monthly_audit");

  return due;
}

function daysSince(iso: string, now: Date): number {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return 999;
  return (now.getTime() - then) / 86_400_000;
}

function monthsSince(iso: string, now: Date): number {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return 999;
  return (now.getFullYear() - then.getFullYear()) * 12 + (now.getMonth() - then.getMonth());
}
