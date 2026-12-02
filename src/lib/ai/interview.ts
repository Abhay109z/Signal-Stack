import { hasLLM } from "@/lib/config";
import { chatJSON } from "./provider";
import { localQuestions, localFollowUp, localSummarise } from "./local";
import { HOUSE_STYLE, PROFILE_SHAPE, buildCompanyContext } from "./prompts";
import type { Company, CompanyProfile, InterviewQuestion } from "@/lib/types";

/**
 * The adaptive interview.
 *
 * Questions are generated from the researched profile, not from a fixed list,
 * so two different companies get two different interviews. We pass the ten
 * themes the brief asks us to cover as a *checklist for coverage*, never as
 * literal question text.
 */

const COVERAGE = [
  "primary business lines and revenue streams",
  "highest-value customer segments",
  "current customer problems and unmet needs",
  "why customers pick them over alternatives",
  "important competitors or substitutes",
  "major industry and market shifts",
  "developments that would materially affect the business",
  "growth priorities for the next 6-12 months",
  "internal information that should influence decisions",
  "the decisions this intelligence system should help them make",
];

export interface GeneratedQuestion {
  area: string;
  question: string;
  rationale: string;
}

export async function generateQuestions(company: Company, profile: CompanyProfile | null): Promise<GeneratedQuestion[]> {
  if (!hasLLM()) return localQuestions(company, profile).slice(0, 10);

  const prompt = `Design a 10-question founder interview for this specific company.

${buildCompanyContext(company, profile)}

Cover these ten themes, one question each (do not use the theme text verbatim — write real, specific questions):
${COVERAGE.map((c, i) => `${i + 1}. ${c}`).join("\n")}

Rules:
- Every question must reference this company's actual products, customers or market. A reader should be able to tell which company this interview is for without being told.
- No two questions may overlap. Assume the founder is busy and slightly impatient.
- Deepen as you go: start with facts, end with the harder strategic questions.
- "area" is a short 2-4 word label. "rationale" is one sentence on why this matters for THIS company.

Return JSON: { "questions": [ { "area": string, "question": string, "rationale": string } ] } with exactly 10 items.`;

  const data = await chatJSON<{ questions: GeneratedQuestion[] }>({
    system: HOUSE_STYLE,
    prompt,
    tag: "interview-gen",
    maxTokens: 2600,
  });
  return (data.questions || []).slice(0, 10);
}

export async function maybeFollowUp(
  company: Company,
  profile: CompanyProfile | null,
  history: InterviewQuestion[],
  lastAnswer: string,
): Promise<GeneratedQuestion | null> {
  const trimmed = lastAnswer.trim();
  // Too short to be worth chasing, or clearly a pass.
  if (trimmed.length < 40) return null;

  if (!hasLLM()) return localFollowUp(company, profile, history, trimmed);

  const asked = history
    .filter((q) => q.answer || q.skipped)
    .map((q) => `Q: ${q.question}\nA: ${q.skipped ? "(skipped)" : q.answer}`)
    .slice(-6)
    .join("\n\n");

  const prompt = `A founder just answered an interview question. Decide whether ONE short follow-up would meaningfully improve the company profile.

${buildCompanyContext(company, profile)}

Recent exchange:
${asked}

If the answer already contains specific, usable detail, reply {"followUp": null}.
Only ask a follow-up if a concrete ambiguity or an unstated number/name/segment would change how we build their signal stack.
Never repeat a question already asked. Max one follow-up.

Return JSON: { "followUp": { "area": string, "question": string, "rationale": string } | null }`;

  try {
    const data = await chatJSON<{ followUp: GeneratedQuestion | null }>({
      system: HOUSE_STYLE,
      prompt,
      tag: "interview-followup",
      maxTokens: 600,
    });
    return data.followUp || null;
  } catch {
    return null; // a follow-up is a nice-to-have; never block the flow on it
  }
}

export async function summariseInterview(
  company: Company,
  profile: CompanyProfile | null,
  qa: InterviewQuestion[],
): Promise<Partial<CompanyProfile>> {
  if (!hasLLM()) return localSummarise(company, profile, qa);

  const transcript = qa
    .filter((q) => q.answer || q.skipped)
    .map((q) => `[${q.area}] ${q.question}\n→ ${q.skipped ? "(skipped: confidential)" : q.answer}`)
    .join("\n\n");

  const prompt = `Turn this founder interview into structured company-intelligence fields.
Merge with what you already know — keep prior facts unless the interview contradicts them.

${buildCompanyContext(company, profile)}

--- INTERVIEW TRANSCRIPT ---
${transcript}
--- END ---

Extract only what is grounded in the transcript or the existing context. Leave a field as an empty array if the interview did not cover it.

Return JSON matching this shape exactly (arrays may be empty):
${PROFILE_SHAPE}`;

  return chatJSON<Partial<CompanyProfile>>({ system: HOUSE_STYLE, prompt, tag: "interview-summary", maxTokens: 2200 });
}
