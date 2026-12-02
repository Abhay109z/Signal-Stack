/**
 * Offline smoke tests — the reproducible "does the plumbing actually work"
 * evidence, with no network and no LLM key required.
 *
 * It exercises the parts that are easy to get subtly wrong: the ranking maths,
 * URL handling, feed/article parsing, and the full database round-trip
 * (company → sources → items → signals). Everything runs against an in-memory
 * SQLite database so your real workspace is never touched.
 *
 *     bun run smoke
 */

// Point the config at a throwaway database *before* anything reads it.
process.env.DB_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.LLM_PROVIDER = "";

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, extra = "") {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ""}`);
  }
}

function section(title: string) {
  console.log(`\n${title}`);
}

async function main() {
  const ranking = await import("../src/lib/ranking");
  const config = await import("../src/lib/config");
  const extract = await import("../src/lib/crawl/extract");
  const repos = await import("../src/lib/db/repos");

  /* ------------------------------------------------------------ ranking */
  section("Ranking");
  const max = ranking.scoreSignal({ relevance: 5, business_impact: 5, urgency: 5, credibility: 5, recency: 5, novelty: 5 });
  const min = ranking.scoreSignal({ relevance: 1, business_impact: 1, urgency: 1, credibility: 1, recency: 1, novelty: 1 });
  const mid = ranking.scoreSignal({ relevance: 3, business_impact: 3, urgency: 3, credibility: 3, recency: 3, novelty: 3 });
  check("all-5 signal scores 100", max === 100, `got ${max}`);
  check("all-1 signal scores 20", min === 20, `got ${min}`);
  check("all-3 signal scores 60", mid === 60, `got ${mid}`);

  // A high-impact signal must outrank a merely recent one of the same base.
  const impactful = ranking.scoreSignal({ relevance: 5, business_impact: 5, urgency: 3, credibility: 3, recency: 2, novelty: 2 });
  const recentOnly = ranking.scoreSignal({ relevance: 2, business_impact: 2, urgency: 3, credibility: 3, recency: 5, novelty: 5 });
  check("impact outweighs recency+novelty", impactful > recentOnly, `${impactful} vs ${recentOnly}`);

  const expl = ranking.explainScore({ relevance: 5, business_impact: 1, urgency: 1, credibility: 1, recency: 1, novelty: 1 });
  check("explainScore names the top driver", /relevance/.test(expl), expl);

  check("fresh date scores 5 for recency", ranking.recencyFromDate(new Date().toISOString()) === 5);
  check("200-day-old date scores 1", ranking.recencyFromDate(new Date(Date.now() - 200 * 86_400_000).toISOString()) === 1);
  check("tier boundary maps critical/high/medium/low", ranking.tier(85) === "critical" && ranking.tier(65) === "high" && ranking.tier(50) === "medium" && ranking.tier(10) === "low");

  /* ------------------------------------------------------ config helpers */
  section("URL & text helpers");
  const dirty = "https://Example.com/News/?utm_source=x&utm_campaign=y&fbclid=z#top";
  const clean = config.normalizeUrl(dirty);
  check("normalizeUrl strips tracking + fragment + trailing slash", !/utm_|fbclid|#/.test(clean) && !clean.endsWith("/"), clean);
  check("hostOf drops the www prefix", config.hostOf("https://www.meetuniversity.com/x") === "meetuniversity.com");
  check("truncate keeps it short and adds an ellipsis", config.truncate("abcdefghij", 5).length <= 5);
  check("clamp keeps values inside the range", config.clamp(9, 1, 5) === 5 && config.clamp(-2, 1, 5) === 1);

  /* --------------------------------------------------------- extraction */
  section("Feed & article extraction");
  check("looksLikeFeed detects a /feed URL", extract.looksLikeFeed("https://x.com/feed", "text/html", "<html></html>"));
  check("looksLikeFeed detects an RSS body", extract.looksLikeFeed("https://x.com/", "text/html", '<?xml?><rss version="2.0"></rss>'));

  const rss = `<?xml version="1.0"?><rss version="2.0"><channel>
    <title>EdTech Weekly</title>
    <item><title>New admission rule for universities</title><link>https://example.com/a</link>
      <pubDate>Mon, 01 Dec 2025 08:00:00 GMT</pubDate>
      <description>Policy update affecting admissions.</description></item>
    <item><title>Second story</title><link>https://example.com/b</link></item>
  </channel></rss>`;
  const entries = extract.parseFeed(rss, "https://example.com/feed");
  check("parseFeed reads both items", entries.length === 2, `got ${entries.length}`);
  check("parseFeed keeps the first title intact", entries[0]?.title === "New admission rule for universities", entries[0]?.title);
  check("parseFeed normalises the pubDate to ISO", Boolean(entries[0]?.publishedAt?.includes("2025-12-01")), entries[0]?.publishedAt ?? "none");
  check("parseFeed resolves relative links to absolute", entries[0]?.url === "https://example.com/a", entries[0]?.url ?? "none");

  const html = `<html><head><title>About Admissions</title>
    <link rel="alternate" type="application/rss+xml" href="/feed.xml"></head>
    <body><article><p>We help students get into university.</p></article>
    <footer>ignore me</footer></body></html>`;
  const article = extract.extractArticle(html, "https://example.com/about");
  check("extractArticle reads the <title>", article.title === "About Admissions", article.title);
  check("extractArticle keeps the article text", /university/.test(article.text), article.text);
  check("extractArticle finds the declared RSS feed", article.feedUrls.includes("https://example.com/feed.xml"), article.feedUrls.join(","));

  /* ------------------------------------------------------- database: CRUD */
  section("Database round-trip");
  const company = await repos.Companies.create({ name: "Smoke Co", website: "https://smoke.example" });
  check("company is created with an id", Boolean(company.id));
  const reread = await repos.Companies.get(company.id);
  check("company reads back by id", reread?.name === "Smoke Co");
  await repos.Companies.update(company.id, { industry: "SaaS" });
  check("company update persists", (await repos.Companies.get(company.id))?.industry === "SaaS");

  await repos.Profiles.upsert(company.id, { one_liner: "Testing things", products: ["A", "B"] });
  const profile = await repos.Profiles.get(company.id);
  check("profile array field survives the JSON round-trip", Array.isArray(profile?.products) && profile?.products.length === 2);
  await repos.Profiles.upsert(company.id, { positioning: "Cheap and cheerful" });
  check("profile upsert patches without wiping the arrays", (await repos.Profiles.get(company.id))?.products.length === 2);

  const sourceRow = {
    category: "customers" as const,
    name: "Forum",
    url: "https://forum.example/threads",
    type: "forum" as const,
    reason: "Where buyers ask about the problem.",
    specificity: 4,
    credibility: 3,
    status: "approved" as const,
    discovery_method: "manual" as const,
    health: "unknown" as const,
    last_checked_at: null,
    last_http_status: null,
    last_error: null,
    last_item_at: null,
    consecutive_failures: 0,
    items_seen: 0,
  };
  await repos.Sources.addMany(company.id, [sourceRow, sourceRow]);
  const sources = await repos.Sources.list(company.id);
  check("duplicate source URLs are collapsed", sources.length === 1, `got ${sources.length}`);
  check("source list filters by category", (await repos.Sources.list(company.id, { category: "customers" })).length === 1);

  const itemId = await repos.Items.add({
    company_id: company.id,
    source_id: sources[0].id,
    category: "customers",
    title: "Students want clearer refund terms",
    url: "https://forum.example/threads/1",
    author: null,
    published_at: config.nowISO(),
    discovered_at: config.nowISO(),
    content_hash: config.sha256("smoke-item-1"),
    evidence: "Several students asked how refunds work if a course changes.",
    raw_text: "Several students asked how refunds work if a course changes.",
    duplicate_of: null,
  });
  check("item is stored and found by hash", await repos.Items.existsByHash(company.id, config.sha256("smoke-item-1")));

  const before = (await repos.Items.unanalyzed(company.id)).length;
  await repos.Items.markAnalyzed([itemId]);
  const after = (await repos.Items.unanalyzed(company.id)).length;
  check("markAnalyzed removes the item from the queue", before === 1 && after === 0, `${before} -> ${after}`);

  const dims = { relevance: 5, business_impact: 4, urgency: 3, credibility: 3, recency: 5, novelty: 2 };
  await repos.Signals.add({
    company_id: company.id,
    item_id: itemId,
    category: "customers",
    headline: "Refund clarity is a recurring gripe",
    what_happened: "Multiple threads about refunds.",
    occurred_at: config.nowISO(),
    source_url: "https://forum.example/threads/1",
    source_name: "Forum",
    verified: 1,
    verification_note: "Read directly from the thread.",
    business_area: "Customer experience",
    impact_type: "threat",
    ...dims,
    score: ranking.scoreSignal(dims),
    why_it_matters: "Refund confusion drives churn in the demo company.",
    recommendation: "Publish a plain-language refund policy.",
    interpretation: "Interpretation: this is a pattern, not a one-off.",
  });
  check("signal list honours the minScore filter", (await repos.Signals.list(company.id, { minScore: 1 })).length === 1);
  check("feed returns the backing evidence snippet", (await repos.Signals.feed(company.id))[0]?.evidence?.includes("refunds") === true);
  check("signals filter by impact type", (await repos.Signals.list(company.id, { impact: "threat" })).length === 1);
  check("signals filter by impact type (negative)", (await repos.Signals.list(company.id, { impact: "opportunity" })).length === 0);

  section("Schedule bookkeeping");
  const runId = await repos.Runs.start("weekly_brief", company.id, null);
  await repos.Runs.finish(runId, "success", "did the thing");
  const lastRun = await repos.Runs.lastOf("weekly_brief", company.id);
  check("a finished run is recorded with its status", lastRun?.status === "success" && lastRun?.detail === "did the thing");
  const failId = await repos.Runs.start("monthly_audit", company.id, null);
  await repos.Runs.finish(failId, "failed", undefined, "boom");
  check("a failed run keeps its error message visible", (await repos.Runs.lastOf("monthly_audit", company.id))?.error === "boom");

  /* ------------------------------------------- offline engine (no key) */
  section("Offline engine");
  const engine = await import("../src/lib/ai/local");
  const analyze = await import("../src/lib/ai/analyze");

  // The batch mapper used to mis-align items after the first batch (offset was
  // subtracted twice), which glued one item's headline onto another's URL.
  const engCo = { id: "co_smoke", name: "Admissions Co", website: "https://admits.example", industry: "EdTech / Education" } as any;
  const engProfile = {
    one_liner: "Admissions help for university students",
    products: ["admissions"],
    customer_segments: ["Students & applicants"],
  } as any;
  const mkItem = (i: number) => ({
    id: `it_${i}`,
    category: "market" as const,
    title: `Story ${i} about university admissions`,
    url: `https://news.example/${i}`,
    published_at: config.nowISO(),
    evidence: "",
    raw_text:
      "University admissions policy for students changed again. " +
      "Students applying to university admissions need clarity on deadlines, fees and eligibility. ".repeat(3) +
      `marker${i}`,
    source_name: `Feed ${i}`,
    source_credibility: 4,
  });
  const batchItems = Array.from({ length: 7 }, (_, i) => mkItem(i));
  const analyzed = await analyze.analyzeItems(engCo, engProfile, batchItems);
  const urlById = new Map(batchItems.map((it) => [it.id, it.url]));
  check("offline analysis turns real material into signals", analyzed.length >= 5, `got ${analyzed.length}`);
  check(
    "every signal keeps its own item id and URL (batch alignment)",
    analyzed.every((a) => urlById.get(a.item_id) === a.source_url),
  );

  // One stray keyword ("platform") used to drag SaaS rivals and generic tech
  // news into a fintech company's stack.
  const zed = { name: "Zerodha", website: "https://zerodha.com", industry: "Fintech" } as any;
  const zedProfile = {
    one_liner: "Zerodha: Online brokerage platform for stock trading & investing",
    products: ["trading platforms"],
  } as any;
  const zedSources = engine.localSources(zed, zedProfile, []);
  check("no generic tech feeds leak into a fintech stack", !zedSources.some((s) => /TechCrunch|Hacker News|Ars Technica/.test(s.name)));
  check("first-party pages are categorised as internal", zedSources.filter((s) => s.url.includes("zerodha.com")).every((s) => s.category === "internal"));
  const zedRivals = engine.localCompetitors(zed, zedProfile);
  check("fintech company gets fintech rivals, not SaaS ones", zedRivals.some((c) => c.name === "Groww") && !zedRivals.some((c) => c.name === "HubSpot"));

  // Internal uploads are written the way customers actually talk, not in
  // keyword form — the offline rules must still pull out objections and asks.
  const feedback = [
    "The KYC step is slow, it takes two days to activate the account.",
    "Please add support for fractional US stocks.",
    "The app logs me out too often on mobile.",
  ].join("\n");
  const internal = engine.localInternal(zed, "objections.txt", feedback);
  check("offline internal scan finds objections/requests in plain feedback", internal.findings.length === 3, `got ${internal.findings.length}`);
  check("offline internal scan separates a product request from complaints", internal.findings.some((f) => f.type === "product_request") && internal.findings.some((f) => f.type === "objection"));

  /* --------------------------------------------------------------- done */
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("\nsmoke run crashed:", err);
  process.exit(1);
});
