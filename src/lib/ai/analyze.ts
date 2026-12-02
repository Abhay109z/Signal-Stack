import { chatJSON } from "./provider";
import { HOUSE_STYLE, buildCompanyContext } from "./prompts";
import { localAnalyze } from "./local";
import { recencyFromDate, scoreSignal } from "@/lib/ranking";
import { clamp, hasLLM, truncate } from "@/lib/config";
import type { Company, CompanyProfile, ImpactType, SourceCategory } from "@/lib/types";

/**
 * Turns raw collected items into analysed signals.
 *
 * The model is forced to answer the exact questions the brief asks of every
 * development: what happened, is it verified, why it matters, which area it
 * hits, opportunity/threat/neutral, how urgent, and what to consider doing. The
 * scoring numbers come back as inputs — the composite score is computed here so
 * ranking stays consistent and auditable.
 */

export interface AnalyzableItem {
  id: string;
  category: SourceCategory;
  title: string;
  url: string | null;
  published_at: string | null;
  evidence: string;
  raw_text: string | null;
  source_name: string;
  source_credibility: number;
}

export interface AnalyzedSignal {
  item_id: string;
  category: SourceCategory;
  headline: string;
  what_happened: string;
  occurred_at: string | null;
  source_url: string | null;
  source_name: string;
  verified: number;
  verification_note: string;
  business_area: string;
  impact_type: ImpactType;
  relevance: number;
  business_impact: number;
  urgency: number;
  credibility: number;
  recency: number;
  novelty: number;
  score: number;
  why_it_matters: string;
  recommendation: string;
  interpretation: string;
}

const BATCH = 5;

interface ModelSignal {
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

async function runBatch(company: Company, profile: CompanyProfile | null, items: AnalyzableItem[], offset: number): Promise<ModelSignal[]> {
  const material = items
    .map((it, i) => {
      const body = truncate(it.raw_text || it.evidence || "", 1200);
      return [
        `### Item ${offset + i} [category: ${it.category}]`,
        `Title: ${it.title}`,
        `Source: ${it.source_name}`,
        `URL: ${it.url ?? "(none)"}`,
        `Published: ${it.published_at ?? "(unknown)"}`,
        `Evidence: ${body}`,
      ].join("\n");
    })
    .join("\n\n");

  const prompt = `Analyse these collected items for the company below. For each, decide whether it is genuinely meaningful, and if so produce a signal.

${buildCompanyContext(company, profile)}

--- ITEMS ---
${material}
--- END ---

For each item index, return an entry. Set "relevant": false for the ones that are noise, off-topic, or too generic to inform a decision (e.g. a homepage snapshot that says nothing new) — do not force a signal out of nothing.
When relevant:
- "headline": <= 100 characters, specific and plain.
- "what_happened": 1-2 factual sentences taken from the evidence. Do not add outside facts.
- "verified": true only if the item's own text supports the claim; false if it is your inference.
- "verification_note": say what would confirm or refute it.
- "business_area": short label like Pricing, Demand, Product, Hiring, Regulation, Positioning, Retention, Operations.
- "impact_type": opportunity | threat | neutral.
- scores are integers 1-5: relevance, business_impact, urgency, novelty.
- "why_it_matters": 1-2 sentences connecting it to THIS company's business. No generic statements.
- "recommendation": one concrete next step, or "" if none.
- "interpretation": your strategic reading, explicitly flagged as yours, or "".

Return JSON: { "signals": [ { "index": number, "relevant": boolean, "headline": string, "what_happened": string, "verified": boolean, "verification_note": string, "business_area": string, "impact_type": string, "relevance": number, "business_impact": number, "urgency": number, "novelty": number, "why_it_matters": string, "recommendation": string, "interpretation": string } ] }`;

  const data = await chatJSON<{ signals: ModelSignal[] }>({
    system: HOUSE_STYLE,
    prompt,
    tag: "analysis",
    maxTokens: 3600,
    temperature: 0.25,
  });
  return data.signals || [];
}

export async function analyzeItems(
  company: Company,
  profile: CompanyProfile | null,
  items: AnalyzableItem[],
  onProgress?: (done: number, total: number) => void,
): Promise<AnalyzedSignal[]> {
  const results: AnalyzedSignal[] = [];

  for (let offset = 0; offset < items.length; offset += BATCH) {
    const slice = items.slice(offset, offset + BATCH);
    let modelSignals: ModelSignal[] = [];
    try {
      modelSignals = hasLLM()
        ? await runBatch(company, profile, slice, offset)
        : localAnalyze(company, profile, slice, offset);
    } catch (err) {
      if (process.env.NODE_ENV !== "production") console.warn("[analysis] batch failed:", (err as Error).message);
      continue;
    }

    for (const ms of modelSignals) {
      if (ms.index == null || ms.index < offset || ms.index >= offset + slice.length) continue;
      if (ms.relevant === false || !ms.headline) continue;
      const item = items[ms.index];
      const credibility = clamp(item.source_credibility || 3, 1, 5);
      const recency = recencyFromDate(item.published_at);
      const dims = {
        relevance: clamp(ms.relevance ?? 3, 1, 5),
        business_impact: clamp(ms.business_impact ?? 3, 1, 5),
        urgency: clamp(ms.urgency ?? 3, 1, 5),
        credibility,
        recency,
        novelty: clamp(ms.novelty ?? 3, 1, 5),
      };
      results.push({
        item_id: item.id,
        category: item.category,
        headline: truncate(ms.headline, 140),
        what_happened: ms.what_happened || item.evidence,
        occurred_at: item.published_at,
        source_url: item.url,
        source_name: item.source_name,
        verified: ms.verified ? 1 : 0,
        verification_note: ms.verification_note || "",
        business_area: ms.business_area || "General",
        impact_type: (["opportunity", "threat", "neutral"] as ImpactType[]).includes(ms.impact_type) ? ms.impact_type : "neutral",
        ...dims,
        score: scoreSignal(dims),
        why_it_matters: ms.why_it_matters || "",
        recommendation: ms.recommendation || "",
        interpretation: ms.interpretation || "",
      });
    }
    onProgress?.(Math.min(offset + BATCH, items.length), items.length);
  }

  return results;
}
