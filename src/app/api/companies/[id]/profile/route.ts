import { Profiles } from "@/lib/db/repos";
import { guard, ok, readId } from "@/lib/api";
import type { CompanyProfile } from "@/lib/types";

const ARRAY_FIELDS = [
  "products",
  "customer_segments",
  "verified_facts",
  "assumptions",
  "revenue_streams",
  "competitors",
  "growth_priorities",
  "key_risks",
  "decision_goals",
] as const;

const TEXT_FIELDS = ["one_liner", "business_model", "positioning", "geography"] as const;

/** Edit the structured profile the founder can correct after the interview. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const patch: Partial<CompanyProfile> = {};

    for (const f of TEXT_FIELDS) {
      if (f in body) patch[f] = typeof body[f] === "string" ? (body[f] as string) : null;
    }
    for (const f of ARRAY_FIELDS) {
      if (f in body) {
        const v = body[f];
        patch[f] = Array.isArray(v) ? (v as string[]).map(String).map((x) => x.trim()).filter(Boolean) : [];
      }
    }

    await Profiles.upsert(id, patch);
    return ok((await Profiles.get(id)) ?? null);
  });
}
