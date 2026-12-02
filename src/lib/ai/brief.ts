import { chatJSON } from "./provider";
import { HOUSE_STYLE, buildCompanyContext } from "./prompts";
import { localBrief } from "./local";
import { hasLLM, truncate } from "@/lib/config";
import type {
  BriefReport,
  BriefSignalRef,
  Company,
  CompanyProfile,
  IntelligenceItem,
  Signal,
  SourceCategory,
} from "@/lib/types";

/**
 * Monday Morning Brief.
 *
 * The model writes the narrative sections; the source appendix is assembled
 * from our own stored evidence so every link in the report is real and
 * traceable. Categories with no signals are marked empty instead of being
 * padded with filler.
 */

export interface BriefInput {
  company: Company;
  profile: CompanyProfile | null;
  signals: Signal[];
  items: IntelligenceItem[];
  period: { start: string; end: string };
  internalFindings?: string[];
}

interface ModelReport {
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

function signalsFor(signals: Signal[], category: SourceCategory): Signal[] {
  return signals.filter((s) => s.category === category).sort((a, b) => b.score - a.score).slice(0, 10);
}

export async function generateBrief(input: BriefInput): Promise<{ report: BriefReport; markdown: string }> {
  const { company, profile, signals, items, period, internalFindings = [] } = input;
  const itemById = new Map(items.map((i) => [i.id, i]));

  const section = (cat: SourceCategory, title: string) => {
    const rows = signalsFor(signals, cat);
    if (!rows.length) return `### ${title}\n(no signals collected this period)`;
    return (
      `### ${title}\n` +
      rows
        .map((s, i) => {
          const item = s.item_id ? itemById.get(s.item_id) : undefined;
          return [
            `[${cat}#${i + 1}] (score ${s.score}) ${s.headline}`,
            `  what: ${s.what_happened}`,
            `  source: ${s.source_name} <${s.source_url ?? "n/a"}> published ${fmt(item?.published_at ?? s.occurred_at)}`,
            `  verified: ${s.verified ? "yes" : "interpretation"}${s.verification_note ? " — " + s.verification_note : ""}`,
            `  area/impact: ${s.business_area} / ${s.impact_type}`,
            `  why it matters: ${s.why_it_matters}`,
            s.recommendation ? `  suggested step: ${s.recommendation}` : "",
            s.interpretation ? `  our interpretation: ${s.interpretation}` : "",
            item?.evidence ? `  evidence: ${truncate(item.evidence, 300)}` : "",
          ]
            .filter(Boolean)
            .join("\n");
        })
        .join("\n\n")
    );
  };

  const material = [
    section("customers", "CUSTOMER SIGNALS"),
    section("competitors", "COMPETITOR INTELLIGENCE"),
    section("market", "MARKET INTELLIGENCE"),
    section("internal", "INTERNAL INTELLIGENCE"),
    internalFindings.length ? `### UPLOADED INTERNAL FINDINGS\n${internalFindings.map((f) => "- " + f).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const emptyCats = (["customers", "competitors", "market", "internal"] as SourceCategory[]).filter(
    (c) => signalsFor(signals, c).length === 0,
  );

  const prompt = `Write this week's Monday Morning Brief for the leadership of ${company.name} (period ${period.start} to ${period.end}).

${buildCompanyContext(company, profile)}

You are writing for a founder who has 5 minutes. Prioritise decisions over narration. Every claim must be traceable to a signal below — do not introduce outside facts.

${material || "No signals were collected this period. Say so plainly in every section and invent nothing."}

Produce JSON with exactly these keys:
{
  "executive_summary": [{ "headline": string, "detail": string }],   // the 5 most important developments, most important first
  "customer_signals": string[],       // emerging problems, recurring complaints, expectations, sentiment, unmet needs
  "competitor_intelligence": string[],// what changed, why it matters, likely implication
  "market_intelligence": string[],    // regulatory, industry, economic, technology shif[...]
  "internal_intelligence": string[],  // objections, sales patterns, lost deals, product requests
  "opportunities": [{ "title": string, "evidence": string, "impact": string, "next_step": string, "priority": "high"|"medium"|"low" }],  // at least 3 if the evidence supports them
  "risks": [{ "title": string, "impact": string, "urgency": "high"|"medium"|"low", "evidence": string }],
  "recommended_actions": [{ "title": string, "reason": string, "owner": string, "priority": "high"|"medium"|"low" }],  // owners are roles, e.g. "Head of Admissions"
  "watchlist": string[],              // early developments to keep an eye on
  "limitations": string[]             // honest coverage gaps for this period
}
Rules: no filler. If a section has nothing real, return an empty array. Never invent a development, number, date or source.`;

  const model = hasLLM()
    ? await chatJSON<ModelReport>({
        system: HOUSE_STYLE,
        prompt,
        tag: "brief",
        maxTokens: 4096,
        temperature: 0.35,
      })
    : localBrief(company, signals, internalFindings);

  const appendix: BriefSignalRef[] = signals
    .slice()
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
    .map((s) => {
      const item = s.item_id ? itemById.get(s.item_id) : undefined;
      return {
        headline: s.headline,
        category: s.category,
        source_name: s.source_name || "Unknown source",
        source_url: s.source_url || "",
        published_at: s.occurred_at,
        verified: Boolean(s.verified),
        evidence: truncate(item?.evidence || s.what_happened, 400),
        why_it_matters: s.why_it_matters,
      };
    });

  const report: BriefReport = {
    company: company.name,
    period: { start: period.start, end: period.end, generated: new Date().toISOString() },
    executive_summary: (model.executive_summary || []).slice(0, 5),
    customer_signals: model.customer_signals || [],
    competitor_intelligence: model.competitor_intelligence || [],
    market_intelligence: model.market_intelligence || [],
    internal_intelligence: model.internal_intelligence || [],
    opportunities: (model.opportunities || []).slice(0, 6).map((o) => ({
      title: o.title,
      evidence: o.evidence,
      impact: o.impact,
      next_step: o.next_step,
      priority: normPriority(o.priority),
    })),
    risks: (model.risks || []).slice(0, 6).map((x) => ({
      title: x.title,
      impact: x.impact,
      urgency: normPriority(x.urgency),
      evidence: x.evidence,
    })),
    recommended_actions: (model.recommended_actions || []).slice(0, 6).map((a) => ({
      title: a.title,
      reason: a.reason,
      owner: a.owner || "Founder",
      priority: normPriority(a.priority),
    })),
    watchlist: model.watchlist || [],
    source_appendix: appendix,
    empty_categories: emptyCats,
    limitations: model.limitations || [],
  };

  return { report, markdown: renderBriefMarkdown(report) };
}

function normPriority(p: string): "high" | "medium" | "low" {
  return p === "high" || p === "low" ? p : "medium";
}

export function renderBriefMarkdown(r: BriefReport): string {
  const out: string[] = [];
  out.push(`# Monday Morning Brief — ${r.company}`);
  out.push(`_Period ${fmt(r.period.start)} → ${fmt(r.period.end)} · generated ${fmt(r.period.generated)}_`);

  out.push(`\n## Executive Summary`);
  if (!r.executive_summary.length) out.push(`_No material developments were collected this period._`);
  r.executive_summary.forEach((e, i) => out.push(`${i + 1}. **${e.headline}** — ${e.detail}`));

  const bullets = (title: string, cat: SourceCategory, rows: string[]) => {
    out.push(`\n## ${title}`);
    if (r.empty_categories.includes(cat) || !rows.length) {
      out.push(`_No meaningful developments in this category this period._`);
      return;
    }
    rows.forEach((row) => out.push(`- ${row}`));
  };
  bullets("Customer Signals", "customers", r.customer_signals);
  bullets("Competitor Intelligence", "competitors", r.competitor_intelligence);
  bullets("Market Intelligence", "market", r.market_intelligence);
  bullets("Internal Business Intelligence", "internal", r.internal_intelligence);

  out.push(`\n## Opportunities Identified`);
  if (!r.opportunities.length) out.push(`_No opportunities met the evidence bar this period._`);
  r.opportunities.forEach((o, i) => {
    out.push(`\n**${i + 1}. ${o.title}** · priority: ${o.priority}`);
    out.push(`- Evidence: ${o.evidence}`);
    out.push(`- Impact: ${o.impact}`);
    out.push(`- Next step: ${o.next_step}`);
  });

  out.push(`\n## Risks & Threats`);
  if (!r.risks.length) out.push(`_No material risks surfaced this period._`);
  r.risks.forEach((x, i) => {
    out.push(`\n**${i + 1}. ${x.title}** · urgency: ${x.urgency}`);
    out.push(`- Impact: ${x.impact}`);
    out.push(`- Evidence: ${x.evidence}`);
  });

  out.push(`\n## Recommended Actions This Week`);
  if (!r.recommended_actions.length) out.push(`_No actions recommended._`);
  r.recommended_actions.forEach((a, i) => out.push(`${i + 1}. **${a.title}** _(owner: ${a.owner}, ${a.priority})_ — ${a.reason}`));

  out.push(`\n## What We Should Watch`);
  if (!r.watchlist.length) out.push(`_Nothing flagged for continued monitoring._`);
  r.watchlist.forEach((w) => out.push(`- ${w}`));

  out.push(`\n## Source Appendix`);
  if (!r.source_appendix.length) out.push(`_No sources cited this period._`);
  r.source_appendix.forEach((s, i) => {
    out.push(
      `${i + 1}. **${s.headline}**\\\n   ${s.source_name} · [link](${s.source_url}) · published ${fmt(s.published_at)} · ${s.verified ? "verified by source" : "interpretation"}\\\n   _Evidence:_ ${s.evidence}`,
    );
  });

  if (r.limitations.length) {
    out.push(`\n## Limitations`);
    r.limitations.forEach((l) => out.push(`- ${l}`));
  }
  return out.join("\n");
}

function fmt(iso: string | null | undefined): string {
  if (!iso) return "n/a";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Date(t).toISOString().slice(0, 10);
}
