import { runCollection } from "@/lib/pipeline";
import { guard, ok, readId } from "@/lib/api";

export const maxDuration = 300;

/**
 * The "monitor now" button: crawl every approved source, then analyse whatever
 * is new. Long-running by nature — the UI shows a spinner and refreshes after.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const started = Date.now();
    const result = await runCollection(id);
    return ok({ ...result, elapsedMs: Date.now() - started });
  });
}
