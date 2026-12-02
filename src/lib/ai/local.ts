import { clamp, hostOf, truncate } from "@/lib/config";
import { recencyFromDate } from "@/lib/ranking";
import type {
  CandidateCompetitor,
  CandidateSource,
  Company,
  CompanyProfile,
  ImpactType,
  InterviewQuestion,
  Signal,
  SourceCategory,
} from "@/lib/types";

/**
 * Offline engine.
 *
 * The product is built around an LLM, but a monitoring tool that dies the
 * moment a key is missing is useless. When no provider is configured every AI
 * call falls back to the rules below. They never invent facts: each output is
 * assembled from the material we actually collected (site text, crawled items,
 * the founder's own answers), and anything we cannot ground is left empty and
 * reported as a limitation rather than filled in.
 */

export const OFFLINE_NOTE =
  "Produced by the built-in offline engine. No LLM key is configured, so these results come from deterministic rules over the material actually collected — they are narrower than a model's, and nothing here is invented.";

/* --------------------------------------------------------------- helpers */

const STOP = new Set(
  "a an the and or but of for to in on at by with from as is are was were be been it its this that these those you your we our they their he she will would can could should may might not no than then so such about into over under more most other".split(
    " ",
  ),
);

function words(s: string): string[] {
  return (s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}

function sentences(s: string): string[] {
  return (s || "")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function hit(text: string, list: RegExp[]): boolean {
  return list.some((re) => re.test(text));
}

function overlap(a: string[], b: Set<string>): number {
  let n = 0;
  for (const w of new Set(a)) if (b.has(w)) n++;
  return n;
}

// Small stable hash so per-company choices don't shift between requests.
function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function pick<T>(arr: T[], seed: number): T {
  return arr[seed % arr.length];
}

/* --------------------------------------------------------------- research */

const SEASONS: [string, RegExp][] = [
  ["Students & applicants", /\b(student|applicant|aspirant|candidate|learner|admission)\b/i],
  ["Working professionals", /\b(professional|working|career|employ|executive|manager)\b/i],
  ["Small & mid businesses", /\b(smb|sme|small business|startup|scale-?up|entrepreneur)\b/i],
  ["Enterprises", /\b(enterprise|corporate|organisation|organization|b2b|fortune)\b/i],
  ["Developers", /\b(developer|engineer|devops|api|sdk)\b/i],
  ["Consumers", /\b(consumer|shopper|customer|user|buyer|household)\b/i],
  ["Institutions", /\b(university|college|school|institute|academy|faculty)\b/i],
];

const GEO: [string, RegExp][] = [
  ["India", /\b(india|indian|bengaluru|bangalore|mumbai|delhi|hyderabad|pune|chennai)\b/i],
  ["United States", /\b(united states|u\.?s\.?|usa|america|new york|california|boston|austin)\b/i],
  ["United Kingdom", /\b(united kingdom|u\.?k\.?|britain|london|england)\b/i],
  ["Europe", /\b(europe|eu|germany|france|berlin|paris|amsterdam|spain|netherlands)\b/i],
  ["Singapore", /\b(singapore|apac)\b/i],
  ["MENA", /\b(dubai|uae|middle east|riyadh|saudi|egypt)\b/i],
];

function guessIndustry(text: string, name: string): string {
  // The company name is repeated so it outweighs a stray mention in the copy.
  const hay = `${name} ${name} ${text}`;
  const table: [RegExp, string][] = [
    [/university|admission|student|course|edtech|learning|college|campus|exam|curriculum/i, "EdTech / Education"],
    [/bank|loan|invest|trading|broker|fintech|payment|wealth|insurance|mutual fund/i, "Fintech"],
    [/crm|saas|software|platform|api|cloud|developer|infrastructure|devops/i, "B2B SaaS"],
    [/health|clinic|patient|medical|diagnos|pharma|wellness/i, "Healthcare"],
    [/logistics|shipping|supply chain|delivery|freight|warehous/i, "Logistics"],
    [/retail|ecommerce|e-commerce|store|shop|marketplace|d2c/i, "Retail / E-commerce"],
    [/media|news|publish|content|streaming|entertainment/i, "Media"],
    [/manufactur|industrial|energy|solar|automotive|machinery/i, "Industrial"],
  ];
  // Score every category and take the strongest — first-match would let one
  // stray mention (e.g. a blog post about learning) mislabel the company.
  let best = "";
  let bestScore = 0;
  for (const [re, label] of table) {
    const hits = hay.match(new RegExp(re.source, "gi"));
    const score = hits ? hits.length : 0;
    if (score > bestScore) {
      bestScore = score;
      best = label;
    }
  }
  // No signal is better than a made-up category.
  return best;
}

function extractProducts(body: string): string[] {
  const out: string[] = [];
  for (const s of sentences(body)) {
    const m = s.match(
      /\b(?:offers?|provides?|delivers?|builds?|offering|platform for|services? include|we (?:offer|provide|build))\b([^.]{6,90})/i,
    );
    if (m) out.push(truncate(m[1].replace(/^[\s:,-]+/, "").trim(), 70));
    if (out.length >= 5) break;
  }
  return [...new Set(out)];
}

export function localResearch(
  company: Company,
  siteText: string,
  pagesRead: string[],
): { patch: Partial<CompanyProfile> & { industry?: string }; raw: string; pagesRead: string[] } {
  const text = siteText || "";
  const read = text.trim().length > 0;
  const title = (text.match(/^#\s+(.+)$/m)?.[1] || "").trim();
  const body = text.replace(/^#.*$/gm, " ").replace(/\s+/g, " ").trim();
  const sents = sentences(body);

  const facts = sents
    .filter((s) => s.length >= 40 && s.length <= 220)
    .filter((s) =>
      /\b(we|our|is|are|offers?|provides?|helps?|platform|service|students?|customers?|users?|teams?|business)\b/i.test(s),
    )
    .slice(0, 6);

  const industry = read ? guessIndustry(body, company.name) : "";
  const segments = read ? SEASONS.filter(([, re]) => re.test(body)).map(([label]) => label) : [];
  const geography = read ? GEO.filter(([, re]) => re.test(body)).map(([label]) => label) : [];
  const products = read ? extractProducts(body) : [];
  const oneLiner = read ? truncate(title.length > 4 ? title : sents[0] || "", 160) : "";

  const assumptions: string[] = [];
  if (!read) {
    assumptions.push(
      "The website could not be read (it blocked the request, was unreachable, or needs JavaScript), so nothing could be extracted. Fill these fields in by hand or from the interview.",
    );
  }
  if (industry) assumptions.push(`Industry tentatively classified as "${industry}" from the language on the site.`);
  if (title.length > 4) assumptions.push(`Positioning inferred from the site's own headline: "${truncate(title, 120)}".`);
  assumptions.push(
    "Competitor names, revenue mix and internal priorities are left blank rather than guessed — add a key or fill these in by hand.",
  );

  const patch: Partial<CompanyProfile> & { industry?: string } = {
    one_liner: oneLiner || null,
    positioning: title.length > 4 ? title : null,
    products,
    customer_segments: segments,
    verified_facts: facts,
    assumptions,
    competitors: [],
    revenue_streams: [],
    growth_priorities: [],
    key_risks: [],
    decision_goals: [],
    geography: geography.join(", ") || null,
    industry,
  };

  return { patch, raw: text, pagesRead };
}

/* -------------------------------------------------------------- interview */

interface Focus {
  company: string;
  product: string;
  segment: string;
  industry: string;
}

function focusOf(company: Company, profile: CompanyProfile | null): Focus {
  return {
    company: company.name,
    product: profile?.products?.[0] || "your core offering",
    segment: profile?.customer_segments?.[0] || "your main customer group",
    industry: company.industry || "your market",
  };
}

export function localQuestions(
  company: Company,
  profile: CompanyProfile | null,
): { area: string; question: string; rationale: string }[] {
  const f = focusOf(company, profile);
  const seed = seedOf(company.id);

  const builders: { area: string; make: (f: Focus, n: number) => string; why: string }[] = [
    {
      area: "Revenue",
      make: (f) =>
        pick(
          [
            `Which parts of ${f.company}'s business actually bring in revenue today, and roughly what share does each contribute?`,
            `Walk me through how ${f.company} makes money — which streams are real and which are still experimental?`,
          ],
          seed + 0,
        ),
      why: "Revenue mix decides which signals deserve attention.",
    },
    {
      area: "Customers",
      make: (f) =>
        `Who is the highest-value customer among ${f.segment.toLowerCase()} for ${f.company}, and what are they really paying for?`,
      why: "Sharpens the customer signals worth monitoring.",
    },
    {
      area: "Unmet needs",
      make: (f) =>
        `What is the most common problem ${f.segment.toLowerCase()} run into before they choose ${f.company}?`,
      why: "Unmet needs are where the next product move comes from.",
    },
    {
      area: "Differentiation",
      make: (f) =>
        `When ${f.segment.toLowerCase()} weigh ${f.company} against the alternatives, why do they pick you — and when do they walk away?`,
      why: "Frames what we should watch in competitor behaviour.",
    },
    {
      area: "Competitors",
      make: (f) =>
        `Who does ${f.company} actually lose deals to, and what do those substitutes get right?`,
      why: "Names the rivals to track in the competitor stack.",
    },
    {
      area: "Market shift",
      make: (f) =>
        `Over the next year, what shift in ${f.industry.toLowerCase()} worries or excites ${f.company} the most?`,
      why: "Sets the market lens for the monitoring sources.",
    },
    {
      area: "Disruption",
      make: (f) =>
        `What single change — a competitor move, a rule change or a technology — would most change ${f.company}'s numbers?`,
      why: "Identifies the developments that must not be missed.",
    },
    {
      area: "Growth",
      make: (f) =>
        `What are ${f.company}'s top priorities for the next 6–12 months, and how would you know they are working?`,
      why: "Anchors the weekly brief to real goals.",
    },
    {
      area: "Internal data",
      make: (f) =>
        `What internal material — CRM notes, support threads, lost-deal reasons, ${f.product.toLowerCase()} feedback — is sitting unused today?`,
      why: "Points the internal uploads at the useful documents.",
    },
    {
      area: "Decisions",
      make: (f) =>
        `Which decisions should this system help ${f.company} make, and how often do they come up?`,
      why: "Keeps the brief pointed at decisions, not news.",
    },
  ];

  return builders.map((b) => ({ area: b.area, question: b.make(f, seed), rationale: b.why }));
}

export function localFollowUp(
  company: Company,
  profile: CompanyProfile | null,
  history: InterviewQuestion[],
  lastAnswer: string,
): { area: string; question: string; rationale: string } | null {
  const a = lastAnswer.trim();
  if (a.length < 40) return null;
  if (/\d/.test(a)) return null; // already carries a concrete number
  return {
    area: "Clarify",
    question: `You mentioned "${truncate(a, 70)}" — can you put a rough number, name or timeframe on it so it becomes something we can monitor?`,
    rationale: "Turns a general answer into something specific enough to track.",
  };
}

export function localSummarise(
  company: Company,
  profile: CompanyProfile | null,
  qa: InterviewQuestion[],
): Partial<CompanyProfile> {
  const patch: Partial<CompanyProfile> = {};
  const push = (key: keyof CompanyProfile, value: string) => {
    const cur = (patch[key] as string[]) ?? (profile?.[key] as string[]) ?? [];
    if (!value || cur.includes(value)) return;
    (patch as any)[key] = [...cur, value].slice(0, 12);
  };
  const splitList = (s: string) =>
    s
      .split(/,|;|\band\b|\//i)
      .map((x) => x.trim())
      .filter((x) => x.length > 1 && x.length < 60)
      .slice(0, 8);

  for (const q of qa) {
    const ans = q.answer?.trim();
    if (!ans) continue;
    const area = (q.area || "").toLowerCase();
    if (/revenue|business line/.test(area)) splitList(ans).forEach((v) => push("revenue_streams", v));
    else if (/customer|segment/.test(area)) splitList(ans).forEach((v) => push("customer_segments", v));
    else if (/competitor|alternative/.test(area)) splitList(ans).forEach((v) => push("competitors", v));
    else if (/growth|priority/.test(area)) push("growth_priorities", truncate(ans, 160));
    else if (/disruption|risk|market shift/.test(area)) push("key_risks", truncate(ans, 160));
    else if (/decision/.test(area)) push("decision_goals", truncate(ans, 160));
    else if (/product|offer/.test(area)) splitList(ans).forEach((v) => push("products", v));
    else push("verified_facts", truncate(ans, 200));
  }
  return patch;
}

/* -------------------------------------------------------------- discovery */

// Established players per category. We only offer these as candidates — the
// crawler still has to reach each site before anything earns a place on the
// stack, and the founder still curates the list.
const COMPETITOR_BOOK: { match: RegExp; players: [string, string][] }[] = [
  {
    match: /educat|edtech|university|student|learning|course|admission|study abroad/i,
    players: [
      ["Yocket", "https://yocket.com"],
      ["Leap Scholar", "https://leapscholar.com"],
      ["Studyportals", "https://www.studyportals.com"],
      ["IDP Education", "https://www.idp.com"],
      ["Shiksha", "https://www.shiksha.com"],
      ["upGrad Abroad", "https://www.upgrad.com"],
      ["Edwise International", "https://www.edwiseinternational.com"],
      ["Great Learning", "https://www.greatlearning.in"],
      ["IEC Abroad", "https://www.iecabroad.com"],
      ["Coursera", "https://www.coursera.org"],
    ],
  },
  {
    match: /fintech|bank|loan|invest|trading|broker|payment|wealth/i,
    players: [
      ["Groww", "https://groww.in"],
      ["Upstox", "https://upstox.com"],
      ["Angel One", "https://www.angelone.in"],
      ["5paisa", "https://www.5paisa.com"],
      ["Dhan", "https://dhan.co"],
      ["ICICI Direct", "https://www.icicidirect.com"],
    ],
  },
  {
    match: /saas|software|crm|cloud|platform|api/i,
    players: [
      ["Zoho", "https://www.zoho.com"],
      ["HubSpot", "https://www.hubspot.com"],
      ["Zendesk", "https://www.zendesk.com"],
      ["Intercom", "https://www.intercom.com"],
      ["Salesforce", "https://www.salesforce.com"],
      ["ServiceNow", "https://www.servicenow.com"],
    ],
  },
  {
    match: /health|clinic|medical|pharma|wellness/i,
    players: [
      ["Practo", "https://www.practo.com"],
      ["Tata 1mg", "https://www.1mg.com"],
      ["Teladoc", "https://www.teladoc.com"],
      ["Zocdoc", "https://www.zocdoc.com"],
    ],
  },
  {
    match: /logistics|supply chain|shipping|freight/i,
    players: [
      ["Delhivery", "https://www.delhivery.com"],
      ["Flexport", "https://www.flexport.com"],
      ["ShipBob", "https://www.shipbob.com"],
    ],
  },
  {
    match: /retail|ecommerce|marketplace|shop|d2c/i,
    players: [
      ["Shopify", "https://www.shopify.com"],
      ["Nykaa", "https://www.nykaa.com"],
      ["Meesho", "https://www.meesho.com"],
    ],
  },
];

export function localCompetitors(company: Company, profile: CompanyProfile | null): CandidateCompetitor[] {
  const hay = `${company.industry || ""} ${profile?.one_liner || ""} ${(profile?.products ?? []).join(" ")}`;
  const named = (profile?.competitors ?? []).map((n) => n.trim()).filter(Boolean);
  const book = bestGroup(COMPETITOR_BOOK, hay)?.players ?? [];

  const selfName = company.name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const selfHost = hostOf(company.website);

  const out: CandidateCompetitor[] = [];
  const seen = new Set<string>();
  const add = (name: string, website: string | null, fromBook: boolean) => {
    const key = name.toLowerCase();
    if (seen.has(key) || out.length >= 10) return;
    // A company is not its own competitor — guard against the preset list
    // naming the company itself.
    if (key.replace(/[^a-z0-9]/g, "") === selfName) return;
    if (website && hostOf(website) === selfHost) return;
    seen.add(key);
    out.push({
      name,
      website,
      kind: "direct",
      positioning: fromBook
        ? `Established player in ${company.industry || "this market"}; a reference point for positioning.`
        : `Named by ${company.name} as an alternative in its market.`,
      why_relevant: `A benchmark for ${company.name}'s pricing and positioning — verify how closely it overlaps.`,
      watch_for: "A pricing change, new feature or expansion overlapping this company's core segment.",
    });
  };

  for (const n of named) add(n, null, false);
  for (const [name, website] of book) add(name, website, true);
  return out;
}

// Curated public feeds, keyed loosely to the inferred industry. The crawler
// still has to reach each one before it lands, so a dead feed costs nothing.
const MARKET_FEEDS: { match: RegExp; feeds: [string, string, string][] }[] = [
  {
    match: /educat|edtech|university|student|learning|course|admission/i,
    feeds: [
      ["The PIE News", "https://thepienews.com/feed/", "International-education business news — intake numbers, visa rules, agent behaviour."],
      ["ICEF Monitor", "https://monitor.icef.com/feed/", "Market analysis of student mobility and recruitment channels."],
      ["Inside Higher Ed", "https://www.insidehighered.com/rss.xml", "Sector coverage of admissions, credentials and higher-ed policy."],
      ["EdSurge", "https://www.edsurge.com/articles_rss", "Education-technology reporting relevant to this company's market."],
      ["The Guardian — Education", "https://www.theguardian.com/education/rss", "Mainstream coverage of universities, students and admissions policy."],
      ["BBC News — Family & Education", "https://feeds.bbci.co.uk/news/education/rss.xml", "Policy and sector news that shapes study-abroad demand."],
      ["Study International", "https://www.studyinternational.com/feed/", "Study-abroad news and country guidance aimed at prospective students."],
      ["The Times of India — Education", "https://timesofindia.indiatimes.com/rssfeeds/913168846.cms", "Home-market education news that moves applicant behaviour."],
      ["The Hindu — Education", "https://www.thehindu.com/education/feeder/default.rss", "Indian education coverage relevant to this company's students."],
      ["Indian Express — Education", "https://indianexpress.com/section/education/feed/", "Admissions, exams and policy in the company's largest market."],
      ["Hindustan Times — Education", "https://www.hindustantimes.com/feeds/rss/education/rssfeed.xml", "Education and exam coverage from a national daily."],
    ],
  },
  {
    match: /fintech|bank|loan|invest|trading|broker|payment|wealth/i,
    feeds: [
      ["Finextra", "https://www.finextra.com/rss/headlines.aspx", "Financial-services news that moves this company's segment."],
      ["ET Markets", "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms", "Market and brokerage coverage in this company's home market."],
    ],
  },
  {
    match: /saas|software|crm|cloud|platform|api/i,
    feeds: [
      ["TechCrunch", "https://techcrunch.com/feed/", "Funding, launches and competitor moves across the software market."],
      ["Ars Technica", "https://feeds.arstechnica.com/arstechnica/index", "Technology coverage that frames the market this company competes in."],
      ["Hacker News (front page)", "https://hnrss.org/frontpage", "Practitioner discussion of tools, pricing and product moves in this space."],
    ],
  },
  {
    match: /health|clinic|medical|pharma|wellness/i,
    feeds: [["MedCity News", "https://medcitynews.com/feed/", "Healthcare-industry reporting tied to this company's sector."]],
  },
  {
    match: /logistics|supply chain|shipping|freight/i,
    feeds: [["FreightWaves", "https://www.freightwaves.com/feed", "Logistics and freight market signals relevant to operations."]],
  },
  {
    match: /retail|ecommerce|marketplace|shop|d2c/i,
    feeds: [["Retail Dive", "https://www.retaildive.com/feeds/news/", "Retail and commerce shifts affecting this company's demand."]],
  },
];

// Communities where the company's customers talk about their problem in their
// own words — the most honest early-warning signal there is.
const CUSTOMER_FEEDS: { match: RegExp; feeds: [string, string, string][] }[] = [
  {
    match: /educat|edtech|university|student|learning|course|admission/i,
    feeds: [
      ["College Confidential", "https://talk.collegeconfidential.com/", "Applicant threads comparing universities, costs and agent experiences."],
      ["Whatuni — Reviews", "https://www.whatuni.com/", "Student reviews that expose expectations and unmet needs."],
      ["r/studyAbroad", "https://www.reddit.com/r/studyAbroad/.rss", "Applicants discussing universities, visas and agent experiences."],
    ],
  },
  {
    match: /saas|software|crm|cloud|platform|api/i,
    feeds: [
      ["r/sales", "https://www.reddit.com/r/sales/.rss", "Buyers and sellers discussing tools, objections and switching."],
      ["r/sysadmin", "https://www.reddit.com/r/sysadmin/.rss", "Practitioners comparing platforms and airing support pain."],
    ],
  },
  {
    match: /fintech|bank|loan|invest|trading|broker|payment|wealth/i,
    feeds: [["r/IndiaInvestments", "https://www.reddit.com/r/IndiaInvestments/.rss", "Retail investors discussing platforms, fees and outages."]],
  },
];

// A company often matches more than one group (Zerodha is "fintech" but its
// copy also says "platform", which would drag in SaaS rivals and generic tech
// news). We score every group and take the single strongest so one stray
// keyword can't widen the stack into unrelated coverage.
function bestGroup<G extends { match: RegExp }>(groups: G[], hay: string): G | null {
  let best: G | null = null;
  let bestScore = 0;
  for (const group of groups) {
    const hits = hay.match(new RegExp(group.match.source, "gi"));
    const score = hits ? hits.length : 0;
    if (score > bestScore) {
      bestScore = score;
      best = group;
    }
  }
  return best;
}

const SITE_PATHS: [string, string][] = [
  ["/blog", "First-party blog — tracked so changes to our own positioning are logged."],
  ["/news", "First-party newsroom — our own announcements and launches."],
  ["/feed", "First-party site feed, if one is published."],
  ["/blog/feed", "First-party blog feed, if one is published."],
  ["/about", "First-party about page — our own positioning and team changes."],
  ["/pricing", "First-party pricing page — watch our own price and packaging changes."],
];

// The company's own public pages are first-party material, so they sit under
// "internal" rather than pretending to be market coverage.
export function localSources(
  company: Company,
  profile: CompanyProfile | null,
  competitors: CandidateCompetitor[],
): CandidateSource[] {
  const out: CandidateSource[] = [];
  const base = company.website.replace(/\/$/, "");
  const hay = `${company.industry || ""} ${profile?.one_liner || ""} ${(profile?.products ?? []).join(" ")}`;

  for (const [path, reason] of SITE_PATHS) {
    out.push({ name: `${company.name} ${path}`, url: base + path, type: "html", category: "internal", reason, specificity: 4, credibility: 4 });
  }
  for (const [name, url, reason] of bestGroup(MARKET_FEEDS, hay)?.feeds ?? []) {
    out.push({ name, url, type: "rss", category: "market", reason, specificity: 3, credibility: 4 });
  }
  for (const [name, url, reason] of bestGroup(CUSTOMER_FEEDS, hay)?.feeds ?? []) {
    out.push({ name, url, type: "forum", category: "customers", reason, specificity: 3, credibility: 3 });
  }
  for (const c of competitors) {
    if (!c.website) continue;
    out.push({
      name: `${c.name} — website`,
      url: c.website,
      type: "html",
      category: "competitors",
      reason: `Direct view of ${c.name}'s positioning, pricing and announcements as they change.`,
      specificity: 4,
      credibility: 4,
    });
  }
  return out;
}

export function localReassess(
  company: Company,
  profile: CompanyProfile | null,
  existing: { id: string; name: string; url: string; category: string; reason: string }[],
  contextChange: string,
): { keep: string[]; drop: { source_id: string; name: string; why: string }[]; add: CandidateSource[]; summary: string } {
  const tokens = new Set(words(contextChange));
  // Only retire sources when the founder signals an actual pivot; a benign
  // update should not silence the whole stack.
  const pivoting = /\b(pivot|no longer|stop|exit|shift(ing)? focus|moving away|instead of|drop|discontinu|wind down)\b/i.test(
    contextChange,
  );

  const keep: string[] = [];
  const drop: { source_id: string; name: string; why: string }[] = [];
  for (const s of existing) {
    const ov = overlap(words(`${s.name} ${s.reason} ${s.category}`), tokens);
    if (!pivoting || ov > 0) keep.push(s.id);
    else drop.push({ source_id: s.id, name: s.name, why: `No overlap with the reported change: "${truncate(contextChange, 80)}".` });
  }

  const add = localSources(company, profile, []).slice(0, 4);
  return {
    keep,
    drop,
    add,
    summary: `Offline reassessment of ${existing.length} source(s) against the reported change. Kept ${keep.length}${
      pivoting ? `, flagged ${drop.length} for pause` : " (no pivot signalled, so nothing was retired)"
    }, and proposed ${add.length} source(s) from the company's own site for review.`,
  };
}

/* --------------------------------------------------------------- analysis */

export interface LocalSignal {
  index: number;
  relevant: boolean;
  headline: string;
  what_happened: string;
  verified: boolean;
  verification_note: string;
  business_area: string;
  impact_type: ImpactType;
  relevance: number;
  business_impact: number;
  urgency: number;
  novelty: number;
  why_it_matters: string;
  recommendation: string;
  interpretation: string;
}

const AREA_RULES: [string, RegExp][] = [
  ["Pricing", /\b(price|pricing|cost|expensive|cheap|discount|subscription|fee|quote|tier)\b/i],
  ["Demand", /\b(demand|growth|lead|traffic|sign-?up|enquir|inquir|season|conversion)\b/i],
  ["Product", /\b(feature|product|release|launch|update|roadmap|integration|api|version)\b/i],
  ["Hiring", /\b(hir|recruit|talent|layoff|headcount|job|appoint)\b/i],
  ["Regulation", /\b(regulat|policy|compliance|law|legal|ban|guideline|accredit|licen[cs])\b/i],
  ["Retention", /\b(churn|retention|cancel|renew|at.?risk|loyal)\b/i],
  ["Operations", /\b(supply|logistics|outage|downtime|latency|incident|backlog|delay)\b/i],
];

const THREAT = /\b(threat|risk|decline|drop|loss|lost|churn|fine|penalt|ban|shortage|outage|layoff|downturn|delay|breach|cut)\b/i;
const OPPORTUNITY = /\b(opportunity|growth|demand|rise|surge|win|launch|partnership|fund|expand|record|award|new market|grant)\b/i;
const URGENT = /\b(urgent|immediately|deadline|today|this week|effective|breach|outage|ban)\b/i;

function areaOf(text: string): string {
  for (const [label, re] of AREA_RULES) if (re.test(text)) return label;
  return "General";
}

const ownWords = (s: string) => words(s);

export function localAnalyze(
  company: Company,
  profile: CompanyProfile | null,
  items: { id: string; title: string; url: string | null; published_at: string | null; evidence: string; raw_text: string | null; source_name: string; category: SourceCategory }[],
  offset: number,
): LocalSignal[] {
  const focus = new Set(
    words(
      [
        company.name,
        company.industry || "",
        profile?.one_liner || "",
        ...(profile?.products ?? []),
        ...(profile?.customer_segments ?? []),
      ].join(" "),
    ),
  );

  return items.map((it, i) => {
    const body = (it.raw_text || it.evidence || "").replace(/\s+/g, " ").trim();
    const index = offset + i;
    const sents = sentences(body);

    // A near-empty snapshot tells us nothing a founder can act on.
    if (body.length < 120 || sents.length === 0) return blank(index);

    const ov = overlap(ownWords(`${it.title} ${body}`), focus);

    // If nothing in the item touches what this company does, we cannot honestly
    // claim it matters to them. Dropping it is better than inventing a link.
    if (focus.size > 0 && ov === 0) return blank(index);

    const what = truncate(sents.slice(0, 2).join(" "), 400);
    const area = areaOf(body);
    const impact: ImpactType = THREAT.test(body) ? "threat" : OPPORTUNITY.test(body) ? "opportunity" : "neutral";
    const relevance = clamp(2 + (ov >= 2 ? 1 : 0) + (ov >= 4 ? 1 : 0) + (ov >= 7 ? 1 : 0), 1, 5);
    const recency = recencyFromDate(it.published_at || undefined);
    const segment = profile?.customer_segments?.[0];

    return {
      index,
      relevant: true,
      headline: truncate(it.title || what, 100),
      what_happened: what,
      verified: true,
      verification_note: "Quoted directly from the source text.",
      business_area: area,
      impact_type: impact,
      relevance,
      business_impact: clamp(impact === "neutral" ? 3 : 4, 1, 5),
      urgency: URGENT.test(body) ? 4 : 3,
      novelty: recency,
      why_it_matters: truncate(
        `${capitalise(area)} development from ${it.source_name}${segment ? `, relevant to ${company.name}'s ${segment.toLowerCase()} segment` : `, relevant to ${company.name}`}.`,
        200,
      ),
      recommendation: "",
      interpretation: "",
    };
  });
}

// The neutral shape used whenever an item is not worth a signal.
function blank(index: number): LocalSignal {
  return {
    index,
    relevant: false,
    headline: "",
    what_happened: "",
    verified: false,
    verification_note: "",
    business_area: "General",
    impact_type: "neutral",
    relevance: 1,
    business_impact: 1,
    urgency: 1,
    novelty: 1,
    why_it_matters: "",
    recommendation: "",
    interpretation: "",
  };
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/* ------------------------------------------------------------------ brief */

const OWNER: Record<string, string> = {
  Pricing: "Head of Revenue",
  Demand: "Head of Marketing",
  Product: "Head of Product",
  Hiring: "People Ops",
  Regulation: "Compliance",
  Retention: "Head of Customer Success",
  Operations: "COO",
  General: "Founder",
};

export interface LocalBrief {
  executive_summary: { headline: string; detail: string }[];
  customer_signals: string[];
  competitor_intelligence: string[];
  market_intelligence: string[];
  internal_intelligence: string[];
  opportunities: { title: string; evidence: string; impact: string; next_step: string; priority: string }[];
  risks: { title: string; impact: string; urgency: string; evidence: string }[];
  recommended_actions: { title: string; reason: string; owner: string; priority: string }[];
  watchlist: string[];
  limitations: string[];
}

function priorityFor(score: number): "high" | "medium" | "low" {
  return score >= 70 ? "high" : score >= 50 ? "medium" : "low";
}

export function localBrief(
  company: Company,
  signals: Signal[],
  internalFindings: string[],
): LocalBrief {
  const ranked = [...signals].sort((a, b) => b.score - a.score);
  const byCat = (cat: SourceCategory) => ranked.filter((s) => s.category === cat);
  const bullets = (cat: SourceCategory) =>
    byCat(cat)
      .slice(0, 8)
      .map((s) => `${s.headline} — ${truncate(s.why_it_matters || s.what_happened, 200)}`);

  const executive_summary = ranked.slice(0, 5).map((s) => ({ headline: s.headline, detail: truncate(s.what_happened, 220) }));

  const opportunities = ranked
    .filter((s) => s.impact_type === "opportunity")
    .slice(0, 6)
    .map((s) => ({
      title: s.headline,
      evidence: truncate(s.what_happened, 220),
      impact: `Ranked relevance ${s.relevance}/5, impact ${s.business_impact}/5 (score ${s.score}).`,
      next_step: s.recommendation || `Review "${truncate(s.headline, 60)}" this week.`,
      priority: priorityFor(s.score),
    }));

  const risks = ranked
    .filter((s) => s.impact_type === "threat")
    .slice(0, 6)
    .map((s) => ({
      title: s.headline,
      impact: truncate(s.what_happened, 220),
      urgency: s.urgency >= 4 ? "high" : s.urgency >= 3 ? "medium" : "low",
      evidence: truncate(s.what_happened, 220),
    }));

  const recommended_actions = ranked.slice(0, 6).map((s) => ({
    title: s.recommendation || `Assess: ${truncate(s.headline, 70)}`,
    reason: truncate(s.why_it_matters || s.what_happened, 200),
    owner: OWNER[s.business_area] || "Founder",
    priority: priorityFor(s.score),
  }));

  const emptyInner = ["customers", "competitors", "market"] as SourceCategory[];
  const limitations: string[] = [OFFLINE_NOTE];
  const missing = emptyInner.filter((c) => byCat(c).length === 0);
  if (missing.length) limitations.push(`No signals in: ${missing.join(", ")}.`);
  if (!signals.length) limitations.push("Nothing was collected this period, so every section is intentionally empty.");

  return {
    executive_summary,
    customer_signals: bullets("customers"),
    competitor_intelligence: bullets("competitors"),
    market_intelligence: bullets("market"),
    internal_intelligence: [...bullets("internal"), ...internalFindings.map((f) => truncate(f, 200))],
    opportunities,
    risks,
    recommended_actions,
    watchlist: ranked.slice(6, 12).map((s) => s.headline),
    limitations,
  };
}

/* --------------------------------------------------------------- internal */

// What a sales or support export actually looks like in the wild: people rarely
// write "this is an objection". We match the plain-language phrasing instead
// ("KYC is slow", "please add …"), and the first rule that fires wins.
const INTERNAL_RULES: { type: string; re: RegExp; impact: ImpactType; urgency: number }[] = [
  {
    type: "objection",
    re: /\b(too expensive|expensive|overpriced|pricing|price[ds]?|costs?|fees?|charges?|objection|hesitat|concern|pushback|complain|slow|takes too long|long wait|delay(?:s|ed)?|confus(?:ing|ed)?|difficult|hard to|complicat|frustrat|annoy|can'?t|cannot|unable|doesn'?t work|don'?t work|not work(?:ing)?|problem|issue|logs? me out)\b/i,
    impact: "threat",
    urgency: 3,
  },
  { type: "lost_deal", re: /\b(lost|losing|cancelled|canceled|cancel|churn|didn'?t (?:buy|close|renew)|went with|switched to|competitor'?s?|unsubscrib)\b/i, impact: "threat", urgency: 4 },
  {
    type: "product_request",
    re: /\b(feature request|requested|requesting|would (?:like|love)|wish|please add|add support|support for|ability to|option to|allow(?: me| us)?|let (?:me|us)\b|can you add|could you (?:add|build|support)|need(?:s)? (?:an?|the)? ?\w* ?(?:option|integration|report|feature|export|api)|missing|integration|want(?:ed)? (?:a|an|to|more))\b/i,
    impact: "opportunity",
    urgency: 3,
  },
  { type: "recurring_question", re: /\b(how do i|how can|question|asked|faq|confus)\b/i, impact: "neutral", urgency: 2 },
  { type: "risk", re: /\b(risk|bug|error|down|outage|breach|complain|escalat)\b/i, impact: "threat", urgency: 4 },
  { type: "sales_pattern", re: /\b(renewed|upsell|cross-?sell|expansion|referred|repeat|conversion|retain|stayed|staying)\b/i, impact: "opportunity", urgency: 3 },
  { type: "sentiment", re: /\b(love|great|happy|delighted|disappoint|frustrat|angry|poor)\b/i, impact: "neutral", urgency: 2 },
];

export interface LocalInternal {
  summary: string;
  themes: string[];
  findings: { type: string; detail: string; evidence: string; impact_type: ImpactType; urgency: number; recommendation: string }[];
}

export function localInternal(company: Company, filename: string, text: string): LocalInternal {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 20 && l.length <= 400);

  const counts = new Map<string, number>();
  const findings: LocalInternal["findings"] = [];

  for (const line of lines) {
    for (const rule of INTERNAL_RULES) {
      if (!rule.re.test(line)) continue;
      counts.set(rule.type, (counts.get(rule.type) || 0) + 1);
      if (findings.length < 20) {
        findings.push({
          type: rule.type,
          detail: truncate(line, 160),
          evidence: line,
          impact_type: rule.impact,
          urgency: rule.urgency,
          recommendation: rule.type === "product_request" ? "Add to the product backlog and size it." : "",
        });
      }
      break;
    }
  }

  // De-duplicate identical lines that matched the same rule twice.
  const seen = new Set<string>();
  const unique = findings.filter((f) => (seen.has(f.evidence) ? false : (seen.add(f.evidence), true)));

  const themes = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t, n]) => `${t.replace(/_/g, " ")} (${n})`);

  const summary = unique.length
    ? `Scanned ${lines.length} line(s) from "${filename}" with the offline engine and found ${unique.length} actionable item(s): ${themes.join(", ") || "mixed signals"}.`
    : `Scanned "${filename}" with the offline engine — no actionable objections, lost-deal reasons or product requests matched the built-in patterns.`;

  return { summary, themes, findings: unique };
}
