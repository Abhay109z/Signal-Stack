import { chatJSON } from "./provider";
import { HOUSE_STYLE, buildCompanyContext } from "./prompts";
import { localInternal } from "./local";
import { hasLLM, truncate } from "@/lib/config";
import type { Company, CompanyProfile } from "@/lib/types";

/**
 * Internal intelligence from uploaded documents (CRM exports, call notes,
 * support threads, review dumps). We look for the patterns a founder can act
 * on — objections, lost-deal reasons, feature asks — not a document summary.
 */

export interface InternalFinding {
  type: string; // objection | lost_deal | product_request | sales_pattern | recurring_question | risk | sentiment
  detail: string;
  evidence: string;
  impact_type: "opportunity" | "threat" | "neutral";
  urgency: number; // 1-5
  recommendation: string;
}

export interface InternalAnalysis {
  summary: string;
  themes: string[];
  findings: InternalFinding[];
}

export async function analyseInternal(
  company: Company,
  profile: CompanyProfile | null,
  filename: string,
  text: string,
): Promise<InternalAnalysis> {
  if (!hasLLM()) return localInternal(company, filename, text);
  const prompt = `Extract actionable business intelligence from this internal document for the company below.

${buildCompanyContext(company, profile)}

Document: ${filename}

--- DOCUMENT START ---
${truncate(text, 14000)}
--- DOCUMENT END ---

Look specifically for: recurring customer objections, reasons deals were lost, feature/product requests, sales patterns, recurring support questions, sentiment trends, and emerging operational risks.
Quote the document for evidence; do not invent anything that is not in the text. If the document does not contain usable signals, say so and return an empty findings list.

Return JSON:
{
  "summary": string,                       // 2-3 sentences on what this document shows
  "themes": string[],                      // short recurring themes
  "findings": [
    { "type": string, "detail": string, "evidence": string, "impact_type": "opportunity"|"threat"|"neutral", "urgency": number, "recommendation": string }
  ]
}`;

  return chatJSON<InternalAnalysis>({
    system: HOUSE_STYLE,
    prompt,
    tag: "internal",
    maxTokens: 2400,
  });
}
