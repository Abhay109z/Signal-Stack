import { Competitors, Sources } from "@/lib/db/repos";
import { buildSignalStack, reassessStack } from "@/lib/pipeline";
import { guard, ok, fail, readId } from "@/lib/api";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const [sources, competitors] = await Promise.all([Sources.list(id), Competitors.list(id)]);
    return ok({ sources, competitors });
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const body = (await req.json().catch(() => ({}))) as { action?: string; change?: string };

    if (body.action === "reassess") {
      if (!body.change || body.change.trim().length < 10) {
        return fail("Describe what changed about the business (at least a sentence).");
      }
      const result = await reassessStack(id, body.change.trim());
      return ok(result);
    }

    // default: build
    const result = await buildSignalStack(id);
    const [sources, competitors] = await Promise.all([Sources.list(id), Competitors.list(id)]);
    return ok({ ...result, sources, competitorList: competitors });
  });
}
