import { nowISO, sha256, truncate } from "@/lib/config";
import {
  Actions,
  Audit,
  Briefs,
  Companies,
  Competitors,
  CrawlRuns,
  Items,
  Profiles,
  Questions,
  Signals,
  Sources,
  Uploads,
} from "@/lib/db/repos";
import { monitorSource, probeUrl, type MonitorResult } from "@/lib/crawl/monitor";
import { researchCompany } from "@/lib/ai/research";
import { generateQuestions, maybeFollowUp, summariseInterview } from "@/lib/ai/interview";
import { discoverCompetitors, discoverSources, reassessSources, type Reassessment } from "@/lib/ai/discovery";
import { analyzeItems, type AnalyzableItem } from "@/lib/ai/analyze";
import { generateBrief } from "@/lib/ai/brief";
import { analyseInternal } from "@/lib/ai/internal";
import { extractText, kindFromName, type UploadKind } from "@/lib/ingest/parse";
import { recencyFromDate, scoreSignal } from "@/lib/ranking";
import { clamp } from "@/lib/config";
import type { Company, CompanyProfile, InterviewQuestion, Signal, SourceCategory } from "@/lib/types";

/* ------------------------------------------------------------ company setup */

export async function createCompany(input: { name: string; website: string }): Promise<{
  company: Company;
  researchError?: string;
  pagesRead?: string[];
}> {
  const website = /^https?:\/\//i.test(input.website) ? input.website : `https://${input.website}`;
  const company = await Companies.create({ name: input.name.trim(), website });

  try {
    const research = await researchCompany(company);
    const { industry, ...profilePatch } = research.patch;
    await Profiles.upsert(company.id, { ...profilePatch, raw_research: truncate(research.raw, 20000) } as Partial<CompanyProfile>);
    if (industry || research.patch.one_liner) {
      await Companies.update(company.id, {
        industry: industry ?? company.industry,
        summary: research.patch.one_liner ?? company.summary,
      });
    }
    return { company: (await Companies.get(company.id))!, pagesRead: research.pagesRead };
  } catch (err) {
    // A failed crawl should not lose the company record — surface it instead.
    return { company: (await Companies.get(company.id))!, researchError: (err as Error).message };
  }
}

export async function companyBundle(companyId: string) {
  const company = await Companies.get(companyId);
  if (!company) return null;
  const [profile, settings] = await Promise.all([Profiles.get(companyId), Companies.getSettings(companyId)]);
  return { company, profile: profile ?? null, settings };
}

/* ---------------------------------------------------------------- interview */

export async function startInterview(companyId: string): Promise<{ questions: InterviewQuestion[]; next: InterviewQuestion | null }> {
  const company = (await Companies.get(companyId))!;
  const profile = (await Profiles.get(companyId)) ?? null;
  let questions = await Questions.list(companyId);

  if (questions.filter((q) => !q.is_followup).length === 0) {
    const generated = await generateQuestions(company, profile);
    if (!generated.length) throw new Error("The model did not return any interview questions. Check your LLM key.");
    await Questions.addMany(
      companyId,
      generated.map((g) => ({ area: g.area, question: g.question, rationale: g.rationale })),
    );
    questions = await Questions.list(companyId);
  }
  return { questions, next: firstUnanswered(questions) };
}

function firstUnanswered(questions: InterviewQuestion[]): InterviewQuestion | null {
  return questions.find((q) => !q.skipped && (q.answer === null || q.answer === undefined)) ?? null;
}

export async function answerQuestion(
  companyId: string,
  questionId: string,
  opts: { answer?: string; skip?: boolean },
): Promise<{ questions: InterviewQuestion[]; next: InterviewQuestion | null; followUp: InterviewQuestion | null; complete: boolean }> {
  const company = (await Companies.get(companyId))!;
  const profile = (await Profiles.get(companyId)) ?? null;
  const before = await Questions.list(companyId);
  const question = before.find((q) => q.id === questionId);
  if (!question) throw new Error("Question not found");

  await Questions.update(questionId, {
    answer: opts.skip ? null : (opts.answer ?? "").trim() || null,
    skipped: opts.skip ? 1 : 0,
    answered_at: nowISO(),
  } as Partial<InterviewQuestion>);

  let followUp: InterviewQuestion | null = null;
  const followUpsSoFar = before.filter((q) => q.is_followup).length;
  if (!opts.skip && question.is_followup === 0 && (opts.answer ?? "").trim().length >= 40 && followUpsSoFar < 4) {
    const suggestion = await maybeFollowUp(company, profile, before, opts.answer!.trim());
    if (suggestion) {
      // Same order_index as the parent, created later → it lands right after it.
      await Questions.insert(companyId, {
        area: suggestion.area,
        question: suggestion.question,
        rationale: suggestion.rationale,
        order_index: question.order_index,
        is_followup: 1,
        parent_id: questionId,
      });
    }
  }

  const questions = await Questions.list(companyId);
  const next = firstUnanswered(questions);
  followUp = questions.find((q) => q.parent_id === questionId && q.is_followup === 1 && !q.answer) ?? null;
  return { questions, next, followUp, complete: next === null };
}

export async function finaliseInterview(companyId: string): Promise<Partial<CompanyProfile>> {
  const company = (await Companies.get(companyId))!;
  const profile = (await Profiles.get(companyId)) ?? null;
  const qa = await Questions.list(companyId);
  const patch = await summariseInterview(company, profile, qa);
  await Profiles.upsert(companyId, patch);
  return patch;
}

/* -------------------------------------------------------------- signal stack */

export async function buildSignalStack(companyId: string): Promise<{
  competitors: number;
  approved: number;
  pending: number;
  rejected: { name: string; url: string; reason: string; category: SourceCategory }[];
}> {
  const company = (await Companies.get(companyId))!;
  const profile = (await Profiles.get(companyId)) ?? null;

  const competitors = await discoverCompetitors(company, profile);
  await Competitors.replaceAll(companyId, competitors);

  const { accepted, rejected } = await discoverSources(company, profile, competitors);

  await Sources.addMany(
    companyId,
    accepted.map((s) => ({
      ...s,
      status: "approved" as const,
      discovery_method: "ai" as const,
      health: "unknown" as const,
      last_checked_at: null,
      last_http_status: null,
      last_error: null,
      last_item_at: null,
      consecutive_failures: 0,
      items_seen: 0,
    })),
  );

  // Sources the model proposed but we could not reach are kept for manual review
  // rather than silently dropped — the user decides whether to approve them.
  const reviewable = rejected.slice(0, 12);
  if (reviewable.length) {
    await Sources.addMany(
      companyId,
      reviewable.map((r) => ({
        name: r.name || r.url,
        url: r.url,
        type: "html" as const,
        category: r.category,
        reason: "Proposed by discovery but not reachable at check time — approve only if you can verify it.",
        specificity: 3,
        credibility: 2,
        status: "pending" as const,
        discovery_method: "ai" as const,
        health: "unknown" as const,
        last_checked_at: nowISO(),
        last_http_status: null,
        last_error: r.reason,
        last_item_at: null,
        consecutive_failures: 1,
        items_seen: 0,
      })),
    );
  }

  const all = await Sources.list(companyId);
  return {
    competitors: competitors.length,
    approved: all.filter((s) => s.status === "approved").length,
    pending: all.filter((s) => s.status === "pending").length,
    rejected,
  };
}

/* --------------------------------------------------------------- collection */

/** Crawl a specific set of sources (client sends the list in batches). */
export async function monitorSources(companyId: string, sourceIds: string[]): Promise<MonitorResult[]> {
  const all = await Sources.list(companyId);
  const byId = new Map(all.map((s) => [s.id, s]));
  const out: MonitorResult[] = [];
  for (const id of sourceIds) {
    const source = byId.get(id);
    if (!source) continue;
    const result = await monitorSource(companyId, source);
    await CrawlRuns.create({
      company_id: companyId,
      source_id: source.id,
      status: result.error ? "error" : "ok",
      items_found: result.found,
      items_new: result.added,
      http_status: result.httpStatus,
      error: result.error ?? null,
    });
    out.push(result);
  }
  return out;
}

const ANALYSIS_CATEGORY_CREDIBILITY = 3;

/** Analyse up to `limit` not-yet-processed items into ranked signals. */
export async function analyzePending(companyId: string, limit = 10): Promise<{ analyzed: number; remaining: number }> {
  const company = (await Companies.get(companyId))!;
  const profile = (await Profiles.get(companyId)) ?? null;
  const raw = await Items.unanalyzed(companyId, limit);

  if (!raw.length) return { analyzed: 0, remaining: 0 };

  const items: AnalyzableItem[] = raw.map((it) => ({
    id: it.id,
    category: it.category,
    title: it.title,
    url: it.url,
    published_at: it.published_at,
    evidence: it.evidence ?? "",
    raw_text: it.raw_text,
    source_name: it.source_name || "Unknown",
    source_credibility: it.source_credibility || ANALYSIS_CATEGORY_CREDIBILITY,
  }));

  const analyzed = await analyzeItems(company, profile, items);
  for (const a of analyzed) {
    await Signals.add({
      company_id: companyId,
      item_id: a.item_id,
      category: a.category,
      headline: a.headline,
      what_happened: a.what_happened,
      occurred_at: a.occurred_at,
      source_url: a.source_url,
      source_name: a.source_name,
      verified: a.verified,
      verification_note: a.verification_note,
      business_area: a.business_area,
      impact_type: a.impact_type,
      relevance: a.relevance,
      business_impact: a.business_impact,
      urgency: a.urgency,
      credibility: a.credibility,
      recency: a.recency,
      novelty: a.novelty,
      score: a.score,
      why_it_matters: a.why_it_matters,
      recommendation: a.recommendation,
      interpretation: a.interpretation,
    });
  }

  // Every item we looked at is now processed — including the ones the model
  // rejected as noise — so the next pass only sees genuinely new material.
  await Items.markAnalyzed(raw.map((r) => r.id));

  const remaining = (await Items.unanalyzed(companyId, limit + 1)).length;
  return { analyzed: analyzed.length, remaining };
}

/** One-shot collection used by the worker / scheduled jobs (no HTTP timeout). */
export async function runCollection(companyId: string): Promise<{ monitored: number; items: number; signals: number }> {
  const sources = await Sources.approved(companyId);
  let items = 0;
  for (const s of sources) {
    const r = await monitorSource(companyId, s);
    items += r.added;
    await CrawlRuns.create({
      company_id: companyId,
      source_id: s.id,
      status: r.error ? "error" : "ok",
      items_found: r.found,
      items_new: r.added,
      http_status: r.httpStatus,
      error: r.error ?? null,
    });
  }
  let signals = 0;
  for (let i = 0; i < 30; i++) {
    const { analyzed, remaining } = await analyzePending(companyId, 10);
    signals += analyzed;
    if (remaining === 0 || analyzed === 0) break;
  }
  return { monitored: sources.length, items, signals };
}

/* -------------------------------------------------------------------- briefs */

export async function generateWeeklyBrief(
  companyId: string,
  trigger: "manual" | "scheduled" = "manual",
): Promise<{ briefId: string; markdown: string; signals: number }> {
  const company = (await Companies.get(companyId))!;
  const profile = (await Profiles.get(companyId)) ?? null;

  const previous = (await Briefs.list(companyId, "weekly"))[0];
  const periodEnd = nowISO();
  const periodStart = previous?.generated_at ?? new Date(Date.now() - 14 * 86_400_000).toISOString();

  let signals = await Signals.since(companyId, periodStart);
  if (!signals.length) signals = await Signals.list(companyId, { limit: 200 }); // first run fallback

  const items = await Items.list(companyId, 300);
  const uploads = await Uploads.list(companyId);
  const internalFindings = uploads.flatMap((u: any) => (u.findings?.findings ?? []).map((f: any) => f.detail)).slice(0, 12);

  const { report, markdown } = await generateBrief({
    company,
    profile,
    signals,
    items,
    period: { start: periodStart, end: periodEnd },
    internalFindings,
  });

  const briefId = await Briefs.create({
    company_id: companyId,
    kind: "weekly",
    period_start: periodStart,
    period_end: periodEnd,
    generated_at: nowISO(),
    trigger,
    status: "ready",
    report: JSON.stringify(report),
    markdown,
    error: null,
  });

  await Actions.addMany(
    companyId,
    briefId,
    report.recommended_actions.map((a) => ({ title: a.title, reason: a.reason, owner: a.owner, priority: a.priority })),
  );

  return { briefId, markdown, signals: signals.length };
}

/* ------------------------------------------------------------- monthly audit */

export interface AuditSummary {
  briefId: string;
  dead: number;
  inactive: number;
  duplicates: number;
  suggestedAdds: number;
  markdown: string;
}

export async function runMonthlyAudit(companyId: string, trigger: "manual" | "scheduled" = "manual"): Promise<AuditSummary> {
  const company = (await Companies.get(companyId))!;
  const profile = (await Profiles.get(companyId)) ?? null;
  const sources = await Sources.list(companyId);
  const approved = sources.filter((s) => s.status === "approved");

  const findings: { source_id?: string | null; finding_type: string; detail: string; recommendation?: string }[] = [];
  let dead = 0;
  let inactive = 0;

  const thirtyDaysAgo = Date.now() - 30 * 86_400_000;
  for (const s of approved) {
    const probe = await probeUrl(s.url).catch((e) => ({ ok: false, status: 0, isFeed: false, title: "", error: (e as Error).message }));
    if (!probe.ok) {
      dead++;
      await Sources.update(s.id, { health: "dead", last_error: probe.error || "unreachable", last_checked_at: nowISO() });
      findings.push({
        source_id: s.id,
        finding_type: "dead_url",
        detail: `${s.name} (${s.url}) is unreachable: ${probe.error || "no response"}.`,
        recommendation: "Replace with a working URL or remove from the stack.",
      });
      continue;
    }
    const lastItem = s.last_item_at ? Date.parse(s.last_item_at) : s.last_checked_at ? Date.parse(s.last_checked_at) : 0;
    if (!lastItem || lastItem < thirtyDaysAgo) {
      inactive++;
      findings.push({
        source_id: s.id,
        finding_type: "inactive",
        detail: `${s.name} has produced no new items in over 30 days.`,
        recommendation: "Confirm it is still relevant; pause it if it has gone quiet.",
      });
    }
  }

  // Duplicate detection: same registrable host and near-identical name.
  const byKey = new Map<string, string[]>();
  for (const s of approved) {
    let host = s.url;
    try {
      host = new URL(s.url).hostname.replace(/^www\./, "");
    } catch {
      /* keep raw */
    }
    const key = `${host}|${s.name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 18)}`;
    byKey.set(key, [...(byKey.get(key) ?? []), s.id]);
  }
  let duplicates = 0;
  for (const [, ids] of byKey) {
    if (ids.length > 1) {
      duplicates++;
      findings.push({
        finding_type: "duplicate",
        detail: `${ids.length} approved sources look like the same feed/page.`,
        recommendation: "Keep one and remove the rest.",
      });
    }
  }

  // Newly discovered sources not already in the stack.
  let suggestedAdds = 0;
  try {
    const competitors = await Competitors.list(companyId);
    const { accepted } = await discoverSources(
      company,
      profile,
      competitors.map((c) => ({ name: c.name, website: c.website, kind: "direct", positioning: "", why_relevant: "", watch_for: "" })),
    );
    const existingUrls = new Set(sources.map((s) => s.url.replace(/\/$/, "")));
    const fresh = accepted.filter((a) => !existingUrls.has(a.url.replace(/\/$/, "")));
    suggestedAdds = fresh.length;
    for (const f of fresh.slice(0, 10)) {
      findings.push({
        finding_type: "suggested_addition",
        detail: `New source discovered: ${f.name} — ${f.reason}`,
        recommendation: `Add ${f.url}`,
      });
    }
  } catch (err) {
    findings.push({ finding_type: "discovery_failed", detail: `New-source discovery skipped: ${(err as Error).message}` });
  }

  const markdown = renderAudit({ company: company.name, dead, inactive, duplicates, suggestedAdds, findings, total: approved.length });
  const briefId = await Briefs.create({
    company_id: companyId,
    kind: "monthly_audit",
    period_start: new Date(Date.now() - 30 * 86_400_000).toISOString(),
    period_end: nowISO(),
    generated_at: nowISO(),
    trigger,
    status: "ready",
    report: JSON.stringify({ dead, inactive, duplicates, suggestedAdds, findings }),
    markdown,
    error: null,
  });
  await Audit.addMany(companyId, briefId, findings);

  return { briefId, dead, inactive, duplicates, suggestedAdds, markdown };
}

function renderAudit(a: {
  company: string;
  total: number;
  dead: number;
  inactive: number;
  duplicates: number;
  suggestedAdds: number;
  findings: { finding_type: string; detail: string; recommendation?: string }[];
}): string {
  const lines = [
    `# Monthly Signal Stack Audit — ${a.company}`,
    `_${new Date().toISOString().slice(0, 10)} · ${a.total} approved sources reviewed_`,
    ``,
    `## Summary`,
    `- Dead / unreachable: **${a.dead}**`,
    `- Inactive (>30 days no items): **${a.inactive}**`,
    `- Suspected duplicates: **${a.duplicates}**`,
    `- Newly discovered candidates to add: **${a.suggestedAdds}**`,
    ``,
    `## Findings`,
  ];
  if (!a.findings.length) lines.push(`_The stack is healthy — nothing to action this month._`);
  a.findings.forEach((f, i) => {
    lines.push(`${i + 1}. **${f.finding_type}** — ${f.detail}${f.recommendation ? `\n   → ${f.recommendation}` : ""}`);
  });
  return lines.join("\n");
}

/* --------------------------------------------------------- internal uploads */

export async function ingestInternal(
  companyId: string,
  filename: string,
  mime: string,
  buffer: Buffer,
): Promise<{ uploadId: string; summary: string; findings: number }> {
  const company = (await Companies.get(companyId))!;
  const profile = (await Profiles.get(companyId)) ?? null;
  const kind = kindFromName(filename, mime) as UploadKind | "unknown";
  const text = await extractText(kind, buffer);
  const analysis = await analyseInternal(company, profile, filename, text);

  const uploadId = await Uploads.add({
    company_id: companyId,
    filename,
    kind,
    size: buffer.length,
    summary: { summary: analysis.summary, themes: analysis.themes },
    findings: analysis,
  });

  // Surface each finding as an internal signal so it flows into the feed + brief.
  for (const [i, f] of analysis.findings.entries()) {
    const dims = {
      relevance: 3,
      business_impact: clamp(f.impact_type === "neutral" ? 3 : 4, 1, 5),
      urgency: clamp(f.urgency ?? 3, 1, 5),
      credibility: 4, // it is the company's own data
      recency: recencyFromDate(nowISO()),
      novelty: 3,
    };
    const itemId = await Items.add({
      company_id: companyId,
      source_id: null,
      category: "internal",
      title: truncate(f.detail, 160),
      url: null,
      author: null,
      published_at: nowISO(),
      discovered_at: nowISO(),
      content_hash: sha256(`${companyId}|${filename}|${i}|${f.detail}`),
      evidence: truncate(f.evidence || f.detail, 700),
      raw_text: truncate(f.evidence || "", 2000),
      duplicate_of: null,
    });
    await Signals.add({
      company_id: companyId,
      item_id: itemId,
      category: "internal",
      headline: truncate(f.detail, 140),
      what_happened: f.detail,
      occurred_at: nowISO(),
      source_url: null,
      source_name: `Internal upload: ${filename}`,
      verified: 1,
      verification_note: "From the company's own uploaded document.",
      business_area: "Internal",
      impact_type: (["opportunity", "threat", "neutral"] as const).includes(f.impact_type as any) ? f.impact_type : "neutral",
      ...dims,
      score: scoreSignal(dims),
      why_it_matters: f.detail,
      recommendation: f.recommendation || "",
      interpretation: "",
    });
  }

  return { uploadId, summary: analysis.summary, findings: analysis.findings.length };
}

/* ------------------------------------------------------- stack reassessment */

export interface ReassessResult extends Reassessment {
  applied_drops: number;
  applied_adds: number;
}

export async function reassessStack(companyId: string, contextChange: string): Promise<ReassessResult> {
  const company = (await Companies.get(companyId))!;
  const profile = (await Profiles.get(companyId)) ?? null;
  const existing = await Sources.list(companyId);

  const result = await reassessSources(
    company,
    profile,
    existing.map((s) => ({ id: s.id, name: s.name, url: s.url, category: s.category, reason: s.reason })),
    contextChange,
  );

  // Pause sources the model says no longer earn their place (kept for history).
  let appliedDrops = 0;
  for (const d of result.drop) {
    if (!d.source_id) continue;
    await Sources.update(d.source_id, { status: "paused", last_error: `Removed after context change: ${d.why}` });
    await Audit.addMany(companyId, null, [
      { source_id: d.source_id, finding_type: "reassess_dropped", detail: d.why, recommendation: "Paused after business context change." },
    ]);
    appliedDrops++;
  }

  // Add the suggested sources (verified before they land).
  const toAdd = result.add.slice(0, 12);
  let appliedAdds = 0;
  if (toAdd.length) {
    const added = await Sources.addMany(
      companyId,
      toAdd.map((s) => ({
        name: s.name,
        url: s.url,
        type: s.type,
        category: s.category,
        reason: s.reason,
        specificity: clamp(Number(s.specificity) || 3, 1, 5),
        credibility: clamp(Number(s.credibility) || 3, 1, 5),
        status: "pending" as const,
        discovery_method: "ai" as const,
        health: "unknown" as const,
        last_checked_at: null,
        last_http_status: null,
        last_error: null,
        last_item_at: null,
        consecutive_failures: 0,
        items_seen: 0,
      })),
    );
    appliedAdds = added;
  }

  return { ...result, applied_drops: appliedDrops, applied_adds: appliedAdds };
}

export type { Signal };
