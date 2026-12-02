import { Signals } from "@/lib/db/repos";
import { guard, ok, readId } from "@/lib/api";

/** Intelligence feed with the filters the brief calls for. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const sp = new URL(req.url).searchParams;
    const minScore = sp.get("minScore");
    const signals = await Signals.feed(id, {
      category: sp.get("category") ?? undefined,
      impact: sp.get("impact") ?? undefined,
      verified: sp.get("verified") ?? undefined,
      minScore: minScore ? Number(minScore) : undefined,
      limit: sp.get("limit") ? Number(sp.get("limit")) : 200,
    });
    return ok(signals);
  });
}
