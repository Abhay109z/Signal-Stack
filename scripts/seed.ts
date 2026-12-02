import { Companies } from "../src/lib/db/repos";
import { createCompany } from "../src/lib/pipeline";
import { activeProvider } from "../src/lib/config";

/**
 * Seed the three demonstration workspaces. This only creates the company
 * records and runs the initial research pass — it never fabricates profile or
 * intelligence data. With no model key the built-in offline engine still runs
 * the research pass over the site's own text.
 *
 *     bun run seed
 */

const TARGETS = [
  { name: "MeetUniversity", website: "https://www.meetuniversity.com", why: "primary demonstration" },
  { name: "Groww", website: "https://groww.in", why: "fintech / retail investing platform" },
  { name: "Freshworks", website: "https://www.freshworks.com", why: "B2B SaaS / customer engagement" },
];

const norm = (u: string) => u.replace(/\/+$/, "");

async function main() {
  const provider = activeProvider();
  console.log(`Engine: ${provider ?? "offline (rules over each site's own text)"}`);
  console.log("");

  const existing = await Companies.list();
  const seen = new Set(existing.map((c) => norm(c.website)));

  for (const t of TARGETS) {
    if (seen.has(norm(t.website))) {
      console.log(`= ${t.name} already configured — skipping`);
      continue;
    }
    const { company, researchError, pagesRead } = await createCompany({ name: t.name, website: t.website });
    console.log(`+ ${t.name} (${t.why}) → ${company.id}`);
    if (pagesRead?.length) console.log(`  read ${pagesRead.length} page(s) from the website`);
    if (researchError) console.log(`  profile research not completed: ${researchError}`);
    seen.add(norm(t.website));
  }

  console.log("\nDone. Open the app and complete the interview, then build each Signal Stack.");
  process.exit(0);
}

main().catch((err) => {
  console.error("seed failed:", err);
  process.exit(1);
});
