/**
 * End-to-end demo runner.
 *
 * Point it at a company you have already set up (via the UI or `bun run seed`)
 * and it walks the whole pipeline in order:
 *
 *   1. build the Signal Stack (discovery + live verification) if it has no
 *      approved sources yet
 *   2. crawl the approved sources and store whatever is new
 *   3. analyse the new material into ranked signals
 *   4. write the Monday Morning Brief
 *
 * The interview is deliberately not automated here — those answers are the
 * founder's and a script has no business inventing them. Complete the interview
 * in the UI first so the profile is real before the brief is written. If no LLM
 * key is set, the script still crawls and then tells you plainly what it skipped.
 *
 *     bun run demo                       # defaults to MeetUniversity
 *     bun run demo "Groww"
 *     bun run demo https://groww.in
 */

import { activeProvider } from "../src/lib/config";
import { Briefs, Companies, Competitors, Sources, Signals, Stats } from "../src/lib/db/repos";
import { buildSignalStack, generateWeeklyBrief, runCollection } from "../src/lib/pipeline";
import type { Company } from "../src/lib/types";

const TARGETS = { minApprovedSources: 20, minCompetitors: 5, minRecords: 30 };

async function resolveCompany(query?: string): Promise<Company | null> {
  const all = await Companies.list();
  if (!all.length) return null;
  if (!query) {
    return all.find((c) => /meetuniversity/i.test(c.name)) ?? all[0];
  }
  const q = query.trim().toLowerCase();
  return (
    all.find((c) => c.name.toLowerCase() === q) ??
    all.find((c) => c.name.toLowerCase().includes(q)) ??
    all.find((c) => c.website.toLowerCase().includes(q)) ??
    null
  );
}

function line() {
  console.log("─".repeat(60));
}

async function main() {
  const arg = process.argv[2];
  const provider = activeProvider();

  if (!provider) {
    console.log("No LLM key configured — running on the built-in offline engine (deterministic rules over collected material).\n");
  }

  const company = await resolveCompany(arg);
  if (!company) {
    console.error(arg ? `No configured company matches "${arg}".` : "No companies configured yet.");
    const all = await Companies.list();
    if (all.length) console.error("Available: " + all.map((c) => c.name).join(", "));
    else console.error("Run `bun run seed` (or add a company in the UI) first.");
    process.exit(1);
  }

  line();
  console.log(`Signal Stack demo — ${company.name} (${company.website})`);
  console.log(`Engine: ${provider ?? "offline (rules over collected material)"}`);
  line();

  /* 1. Signal Stack ------------------------------------------------------- */
  let approved = await Sources.approved(company.id);
  if (!approved.length) {
    console.log("No sources yet — building the Signal Stack (discovery + verification)…");
    const built = await buildSignalStack(company.id);
    console.log(
      `  competitors proposed: ${built.competitors} · approved sources: ${built.approved} · pending review: ${built.pending}`,
    );
    if (built.rejected.length) {
      console.log(`  ${built.rejected.length} candidate URL(s) could not be reached and were left as pending.`);
    }
    approved = await Sources.approved(company.id);
  }
  console.log(`Approved sources on the stack: ${approved.length}`);

  /* 2 + 3. Crawl & analyse ------------------------------------------------ */
  console.log("Crawling approved sources and analysing new material…");
  const collected = await runCollection(company.id);
  console.log(
    `  monitored ${collected.monitored} source(s) · ${collected.items} new item(s) · ${collected.signals} new signal(s)`,
  );

  /* 4. Brief -------------------------------------------------------------- */
  console.log("Writing the Monday Morning Brief…");
  const brief = await generateWeeklyBrief(company.id, "manual");
  console.log(`  brief ${brief.briefId} ready — ${brief.signals} signal(s) considered.`);

  /* Summary --------------------------------------------------------------- */
  const stats = await Stats.forCompany(company.id);
  const competitors = await Competitors.list(company.id);
  const briefs = await Briefs.list(company.id);
  const top = await Signals.list(company.id, { limit: 5 });

  line();
  console.log("Summary");
  console.log(`  approved sources : ${stats.approved} / ${stats.sources}`);
  console.log(`  competitors      : ${competitors.length}`);
  console.log(`  intelligence items collected : ${stats.items}`);
  console.log(`  ranked signals   : ${stats.signals}`);
  console.log(`  briefs           : ${briefs.length}`);

  if (top.length) {
    console.log("\n  Top signals by importance:");
    for (const s of top) {
      console.log(`   • [${s.score}] ${s.headline}  (${s.category}, ${s.impact_type})`);
    }
  }

  line();
  console.log("Minimum demonstration targets");
  const met = (ok: boolean) => (ok ? "met" : "not met yet");
  console.log(`  ≥${TARGETS.minApprovedSources} approved sources : ${stats.approved} — ${met(stats.approved >= TARGETS.minApprovedSources)}`);
  console.log(`  ${TARGETS.minCompetitors}–10 competitors     : ${competitors.length} — ${met(competitors.length >= TARGETS.minCompetitors)}`);
  console.log(`  ≥${TARGETS.minRecords} intelligence records : ${stats.signals} — ${met(stats.signals >= TARGETS.minRecords)}`);
  console.log(`  ≥1 Monday brief        : ${briefs.length} — ${met(briefs.length >= 1)}`);
  line();

  process.exit(0);
}

main().catch((err) => {
  console.error("\ndemo run failed:", err);
  process.exit(1);
});
