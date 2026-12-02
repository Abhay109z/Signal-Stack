import { hasLLM } from "@/lib/config";
import { chatJSON } from "./provider";
import { localCompetitors, localSources, localReassess } from "./local";
import { HOUSE_STYLE, buildCompanyContext } from "./prompts";
import { mapLimit } from "@/lib/async";
import { probeUrl } from "@/lib/crawl/monitor";
import { normalizeUrl } from "@/lib/config";
import type { CandidateCompetitor, CandidateSource, Company, CompanyProfile, SourceCategory } from "@/lib/types";

/**
 * Source intelligence.
 *
 * The model proposes sources with a justification; the crawler then *verifies*
 * every one by actually fetching it. Nothing lands in the stack on the model's
 * word alone — an unreachable or robots-blocked URL is dropped and reported.
 */

export async function discoverCompetitors(company: Company, profile: CompanyProfile | null): Promise<CandidateCompetitor[]> {
  if (!hasLLM()) return localCompetitors(company, profile);

  const prompt = `Identify the 5-10 most relevant competitors, substitutes or adjacent players for this company.

${buildCompanyContext(company, profile)}

Rules:
- Include a mix of "direct" rivals, "indirect" alternatives and "substitute" ways a customer could solve the problem without them.
- "why_relevant": one sentence on the specific overlap with this company.
- "watch_for": the one competitor move that would actually hurt them (pricing, expansion, a feature, a hire, a partnership).
- Use real, currently-existing organisations. If unsure a website is correct, set website to null rather than guessing a URL.

Return JSON: { "competitors": [ { "name": string, "website": string|null, "kind": "direct"|"indirect"|"substitute", "positioning": string, "why_relevant": string, "watch_for": string } ] }`;

  const data = await chatJSON<{ competitors: CandidateCompetitor[] }>({
    system: HOUSE_STYLE,
    prompt,
    tag: "competitors",
    maxTokens: 2200,
  });
  return (data.competitors || []).slice(0, 10);
}

interface RawCandidate extends CandidateSource {}

async function proposeSources(company: Company, profile: CompanyProfile | null, competitors: CandidateCompetitor[]): Promise<RawCandidate[]> {
  const compNames = competitors.map((c) => c.name).join(", ");
  const prompt = `Propose intelligence sources to monitor for this company, across four categories.

${buildCompanyContext(company, profile)}
Competitors already identified: ${compNames || "(none yet)"}

Categories and what to propose (aim for 6-9 per category):
- customers: places where THEIR customers discuss the problem — subreddits, forums (e.g. GradCafe, College Confidential), review sites (Trustpilot, G2, Shiksha), Q&A (Quora), community blogs. Focus on the *problem*, not brand mentions.
- competitors: competitor newsrooms/blogs/pricing pages and sector news that covers them.
- market: regulators and policy bodies, sector trade press, funding/market news. For regulated fields include the actual regulator.
- internal: only placeholders the user can later replace with CRM/feedback uploads — propose at most one, and mark reason accordingly.

Hard rules:
- Prefer RSS/Atom feeds and stable public pages that are regularly updated. Set "type" to "rss"|"news"|"html"|"forum"|"review"|"regulatory".
- Every source needs a one-sentence "reason" tied to THIS company's problem space. No generic "industry news" without a reason.
- "specificity" and "credibility" are integers 1-5.
- Use real, stable URLs you are confident exist. Never invent deep links; prefer a domain root or a well-known feed path.

Return JSON: { "sources": [ { "name": string, "url": string, "type": string, "category": "customers"|"competitors"|"market"|"internal", "reason": string, "specificity": number, "credibility": number } ] }`;

  const data = await chatJSON<{ sources: RawCandidate[] }>({
    system: HOUSE_STYLE,
    prompt,
    tag: "sources",
    maxTokens: 3600,
  });
  return data.sources || [];
}

export interface DiscoveryOutcome {
  accepted: CandidateSource[];
  rejected: { name: string; url: string; reason: string; category: SourceCategory }[];
}

/** Propose → verify every URL by fetching it → return only what actually resolves. */
export async function discoverSources(
  company: Company,
  profile: CompanyProfile | null,
  competitors: CandidateCompetitor[],
): Promise<DiscoveryOutcome> {
  const proposed = hasLLM()
    ? await proposeSources(company, profile, competitors)
    : localSources(company, profile, competitors);

  // Competitor homepages are strong signals even if the model forgot them.
  for (const c of competitors) {
    if (!c.website) continue;
    proposed.push({
      name: `${c.name} — website`,
      url: c.website,
      type: "html",
      category: "competitors",
      reason: `Direct view of ${c.name}'s positioning, pricing and announcements as they change.`,
      specificity: 4,
      credibility: 4,
    });
  }

  // De-duplicate before we hit the network.
  const byUrl = new Map<string, RawCandidate>();
  for (const s of proposed) {
    if (!s?.url) continue;
    let url: string;
    try {
      url = normalizeUrl(s.url);
    } catch {
      continue;
    }
    if (!/^https?:\/\//i.test(url)) continue;
    const key = url.replace(/^https?:\/\//, "").replace(/\/$/, "");
    if (!byUrl.has(key)) byUrl.set(key, { ...s, url });
  }
  const candidates = [...byUrl.values()].slice(0, 34);

  const verdicts = await mapLimit(candidates, 5, async (c) => {
    const probe = await probeUrl(c.url).catch((e) => ({ ok: false, status: 0, isFeed: false, title: "", error: (e as Error).message }));
    return { c, probe };
  });

  const accepted: CandidateSource[] = [];
  const rejected: DiscoveryOutcome["rejected"] = [];

  for (const { c, probe } of verdicts) {
    const category = (["customers", "competitors", "market", "internal"] as SourceCategory[]).includes(c.category as any)
      ? (c.category as SourceCategory)
      : "market";
    if (!probe.ok || probe.status >= 400) {
      rejected.push({ name: c.name, url: c.url, reason: probe.error || `HTTP ${probe.status}`, category });
      continue;
    }
    accepted.push({
      name: c.name,
      url: c.url,
      type: (probe.isFeed ? "rss" : c.type) as CandidateSource["type"],
      category,
      reason: c.reason,
      specificity: clampInt(c.specificity),
      credibility: clampInt(c.credibility),
    });
  }

  return { accepted, rejected };
}

function clampInt(n: unknown, def = 3): number {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.max(1, Math.min(5, v)) : def;
}

export interface Reassessment {
  keep: string[];
  drop: { source_id: string; name: string; why: string }[];
  add: CandidateSource[];
  summary: string;
}

/**
 * Re-evaluate an existing stack after the business context changes. This is the
 * stress-test path: tell the system the business has shifted and it should say
 * which sources no longer earn their place and what to add instead.
 */
export async function reassessSources(
  company: Company,
  profile: CompanyProfile | null,
  existing: { id: string; name: string; url: string; category: string; reason: string }[],
  contextChange: string,
): Promise<Reassessment> {
  if (!hasLLM()) return localReassess(company, profile, existing, contextChange);

  const list = existing
    .map((s, i) => `${i + 1}. [${s.category}] ${s.name} — ${s.url}\n   current reason: ${s.reason}`)
    .join("\n");

  const prompt = `The business context for this company has changed. Re-evaluate its monitoring sources.

${buildCompanyContext(company, profile)}

CHANGE REPORTED BY THE FOUNDER:
"${contextChange}"

CURRENT SOURCES:
${list || "(none)"}

Decide which existing sources still earn their place, which should be dropped, and what new sources to add. Ground every judgement in the reported change.

Return JSON:
{
  "keep": string[],                          // source names to keep
  "drop": [{ "name": string, "why": string }],
  "add": [{ "name": string, "url": string, "type": string, "category": "customers"|"competitors"|"market"|"internal", "reason": string, "specificity": number, "credibility": number }],
  "summary": string                          // 2-3 sentences explaining what changed and why
}`;

  const data = await chatJSON<{
    keep: string[];
    drop: { name: string; why: string }[];
    add: CandidateSource[];
    summary: string;
  }>({ system: HOUSE_STYLE, prompt, tag: "reassess", maxTokens: 2600 });

  const nameToId = new Map(existing.map((s) => [s.name.toLowerCase(), s.id]));
  const keepUrls: string[] = [];
  const drop: Reassessment["drop"] = [];
  for (const name of data.keep || []) {
    const id = nameToId.get(name.toLowerCase());
    if (id) keepUrls.push(id);
  }
  for (const d of data.drop || []) {
    drop.push({ source_id: nameToId.get(d.name.toLowerCase()) || "", name: d.name, why: d.why });
  }

  return { keep: keepUrls, drop, add: data.add || [], summary: data.summary || "" };
}
