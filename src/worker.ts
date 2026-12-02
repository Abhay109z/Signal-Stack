import { config } from "./lib/config";
import { Companies } from "./lib/db/repos";
import { dueJobs, runMonthlyForCompany, runWeeklyForCompany } from "./lib/schedule";

/**
 * Local scheduler. On hosts without cron (or for a laptop demo) this process
 * polls each company's cadence and fires whatever is due. It is intentionally
 * dumb: check → run → sleep, so a restart never causes a double-run.
 *
 *     bun run worker
 *
 * Set ENABLE_SCHEDULER=true; the poll interval defaults to 30 minutes.
 */

const POLL_MS = Number(process.env.SCHEDULER_POLL_MS || 30 * 60 * 1000);

async function tick() {
  const companies = await Companies.list();
  for (const company of companies) {
    for (const job of await dueJobs(company.id)) {
      const label = job === "weekly_brief" ? "weekly" : "monthly";
      console.log(`[worker] ${company.name}: running ${label} job`);
      const outcome = job === "weekly_brief"
        ? await runWeeklyForCompany(company.id, "scheduled")
        : await runMonthlyForCompany(company.id, "scheduled");
      console.log(`[worker] ${company.name}: ${outcome.ok ? "ok" : "FAILED"} — ${outcome.error ?? outcome.detail}`);
    }
  }
}

async function main() {
  if (!config.enableScheduler) {
    console.log("[worker] ENABLE_SCHEDULER is not true — nothing to do. Set it to true to run scheduled jobs.");
    console.log("[worker] You can still trigger runs manually from the dashboard or the /api/cron/* routes.");
    return;
  }
  console.log(`[worker] started (driver=${config.dbDriver}, poll=${POLL_MS}ms)`);
  // run once at boot, then on the interval
  await tick().catch((e) => console.error("[worker] tick failed:", e));
  setInterval(() => tick().catch((e) => console.error("[worker] tick failed:", e)), POLL_MS);
}

main().catch((err) => {
  console.error("[worker] fatal:", err);
  process.exit(1);
});
