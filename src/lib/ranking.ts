import type { Signal } from "@/lib/types";

/**
 * Signal ranking.
 *
 * Six dimensions, each 1–5, combined into a 0–100 importance score. We keep the
 * dimensions separate on the signal row so the UI can show *why* something
 * ranked highly — an aggregate number on its own tells the reader nothing.
 *
 * Note the deliberate split: `credibility` reflects the source, `relevance`
 * reflects the fit to this company, and neither is the same as whether the
 * underlying event is *true*. We never treat a model's confidence as proof.
 */

export const WEIGHTS = {
  relevance: 0.25,
  business_impact: 0.25,
  urgency: 0.15,
  credibility: 0.15,
  recency: 0.1,
  novelty: 0.1,
} as const;

export type Dimension = keyof typeof WEIGHTS;

export interface Scorable {
  relevance: number;
  business_impact: number;
  urgency: number;
  credibility: number;
  recency: number;
  novelty: number;
}

export function scoreSignal(s: Scorable): number {
  let total = 0;
  for (const key of Object.keys(WEIGHTS) as Dimension[]) {
    const value = Math.max(1, Math.min(5, Number((s as any)[key] ?? 3)));
    total += (value / 5) * WEIGHTS[key];
  }
  return Math.round(total * 1000) / 10; // one decimal, 0–100
}

/** Human-readable justification of the score, ordered by how much each part moved it. */
export function explainScore(s: Scorable): string {
  const parts = (Object.keys(WEIGHTS) as Dimension[]).map((k) => ({
    k,
    value: Number((s as any)[k] ?? 3),
    contribution: (Number((s as any)[k] ?? 3) / 5) * WEIGHTS[k],
  }));
  parts.sort((a, b) => b.contribution - a.contribution);
  const label: Record<Dimension, string> = {
    relevance: "relevance to the company",
    business_impact: "business impact",
    urgency: "urgency",
    credibility: "source credibility",
    recency: "recency",
    novelty: "novelty",
  };
  const top = parts.slice(0, 3).map((p) => `${label[p.k]} (${p.value}/5)`);
  return `Ranked on ${top.join(", ")}.`;
}

/** Derive a 1–5 recency score from how many days old a development is. */
export function recencyFromDate(iso: string | null | undefined): number {
  if (!iso) return 3;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 3;
  const days = (Date.now() - t) / 86_400_000;
  if (days <= 2) return 5;
  if (days <= 7) return 4;
  if (days <= 30) return 3;
  if (days <= 90) return 2;
  return 1;
}

export function sortByScore(signals: Signal[]): Signal[] {
  return [...signals].sort((a, b) => b.score - a.score);
}

export function tier(score: number): "critical" | "high" | "medium" | "low" {
  if (score >= 78) return "critical";
  if (score >= 62) return "high";
  if (score >= 45) return "medium";
  return "low";
}
