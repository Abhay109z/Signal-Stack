import type { Company, CompanyProfile } from "@/lib/types";

/** Compact, token-efficient description of what we know about a company. */
export function buildCompanyContext(company: Company, profile?: CompanyProfile | null): string {
  const p = profile;
  const lines: string[] = [
    `Company: ${company.name}`,
    `Website: ${company.website}`,
  ];
  const push = (label: string, value?: string | string[] | null) => {
    if (!value) return;
    const v = Array.isArray(value) ? value.filter(Boolean).join("; ") : value;
    if (v && String(v).trim()) lines.push(`${label}: ${v}`);
  };

  push("Industry", company.industry);
  push("One-liner", p?.one_liner);
  push("Business model", p?.business_model);
  push("Products / services", p?.products);
  push("Customer segments", p?.customer_segments);
  push("Positioning", p?.positioning);
  push("Revenue streams", p?.revenue_streams);
  push("Known competitors / substitutes", p?.competitors);
  push("Growth priorities (next 6-12 months)", p?.growth_priorities);
  push("Key risks leadership worries about", p?.key_risks);
  push("Decisions the intelligence should inform", p?.decision_goals);
  push("Geography", p?.geography);
  if (p?.verified_facts?.length) push("Verified facts (from public sources)", p.verified_facts);
  if (p?.assumptions?.length) push("Working assumptions (unverified)", p.assumptions);

  return lines.join("\n");
}

export const HOUSE_STYLE = `You are the analysis engine behind "Signal Stack", a business-intelligence tool used by founders and CEOs.
Rules you never break:
- Be concrete. Name the company, the product, the number, the requirement. No generic filler.
- Never invent facts, statistics, dates or events. If something is not in the provided material, do not assert it.
- Separate what a source actually says (evidence) from your own inference (interpretation).
- Prefer short, direct sentences a busy executive would read. No corporate fluff, no emojis.
- Output must match the requested JSON shape exactly.`;

export const PROFILE_SHAPE = `{
  "one_liner": string,
  "business_model": string,
  "products": string[],
  "customer_segments": string[],
  "positioning": string,
  "revenue_streams": string[],
  "verified_facts": string[],
  "assumptions": string[],
  "growth_priorities": string[],
  "key_risks": string[],
  "decision_goals": string[],
  "geography": string,
  "industry": string
}`;
