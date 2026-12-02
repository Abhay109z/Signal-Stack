import { fetchText } from "@/lib/crawl/http";
import { checkRobots } from "@/lib/crawl/robots";
import { extractArticle } from "@/lib/crawl/extract";
import { hasLLM, hostOf, truncate } from "@/lib/config";
import { chatJSON } from "./provider";
import { localResearch } from "./local";
import { HOUSE_STYLE, PROFILE_SHAPE } from "./prompts";
import type { Company, CompanyProfile } from "@/lib/types";

export interface ResearchResult {
  patch: Partial<CompanyProfile> & { industry?: string };
  raw: string;
  pagesRead: string[];
}

const INTERESTING = [
  "about",
  "pricing",
  "price",
  "services",
  "solutions",
  "products",
  "admissions",
  "courses",
  "programs",
  "what-we-do",
  "how-it-works",
  "platform",
];

// Anti-bot interstitials look like real pages but say nothing about the company.
// Reading them as content would poison the profile, so we treat them as blocked.
const BLOCK_PAGE =
  /(just a moment|client challenge|attention required|checking your browser|enable javascript and cookies|verify (you are|that you are) human|are you a robot|ddos protection|access denied|request blocked)/i;

function looksBlocked(title: string, text: string): boolean {
  return BLOCK_PAGE.test(`${title} ${text.slice(0, 400)}`);
}

/** Read the homepage plus a few high-signal internal pages. */
async function collectSiteText(website: string): Promise<{ text: string; pagesRead: string[] }> {
  const pagesRead: string[] = [];
  const chunks: string[] = [];

  const root = await fetchText(website);
  if (!root.ok) return { text: "", pagesRead };
  const home = extractArticle(root.body, root.finalUrl);
  pagesRead.push(root.finalUrl);
  if (looksBlocked(home.title, home.text)) return { text: "", pagesRead };
  chunks.push(`# ${home.title}\n${home.text}`);

  const host = hostOf(root.finalUrl);
  const candidates = home.links
    .filter((l) => hostOf(l) === host)
    .filter((l) => INTERESTING.some((k) => l.toLowerCase().includes(k)))
    .slice(0, 3);

  for (const url of candidates) {
    if (pagesRead.includes(url)) continue;
    const robots = await checkRobots(url);
    if (!robots.allowed) continue;
    const res = await fetchText(url);
    if (!res.ok) continue;
    const art = extractArticle(res.body, res.finalUrl);
    if (looksBlocked(art.title, art.text)) continue;
    pagesRead.push(res.finalUrl);
    chunks.push(`# ${art.title}\n${art.text}`);
  }

  return { text: truncate(chunks.join("\n\n"), 12000), pagesRead };
}

export async function researchCompany(company: Company): Promise<ResearchResult> {
  const { text, pagesRead } = await collectSiteText(company.website);

  if (!hasLLM()) return localResearch(company, text, pagesRead);

  const prompt = `Study this company from its own website content, then produce a structured profile.

Company name: ${company.name}
Website: ${company.website}

--- WEBSITE CONTENT START ---
${text || "(site could not be read — rely only on the company name and URL, and mark everything as an assumption)"}
--- WEBSITE CONTENT END ---

Requirements:
- "verified_facts": only things explicitly stated in the content above.
- "assumptions": inferences you are drawing that the content does NOT confirm. Be honest here.
- "industry": a short standard category (e.g. "EdTech", "B2B SaaS", "Logistics").
- "competitors": realistic competitors or substitutes in this category; it is fine to leave empty if genuinely unclear.
- "revenue_streams": how this business plausibly makes money (label speculative ones inside assumptions too).
Return JSON only, matching this shape exactly:
${PROFILE_SHAPE}`;

  const patch = await chatJSON<Partial<CompanyProfile> & { industry?: string }>({
    system: HOUSE_STYLE,
    prompt,
    tag: "research",
    maxTokens: 2400,
  });

  return { patch, raw: text, pagesRead };
}
