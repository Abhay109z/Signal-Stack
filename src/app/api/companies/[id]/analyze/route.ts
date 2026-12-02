import { analyzePending } from "@/lib/pipeline";
import { guard, ok, readId } from "@/lib/api";

/** Analyse any collected-but-unprocessed items without re-crawling. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const body = (await req.json().catch(() => ({}))) as { limit?: number };
    const result = await analyzePending(id, Math.min(Number(body.limit) || 10, 30));
    return ok(result);
  });
}
