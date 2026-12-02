import { Sources } from "@/lib/db/repos";
import { guard, ok, fail } from "@/lib/api";

/** Approve/pause/reject a source, or edit its justification. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string; sourceId: string }> }) {
  return guard(async () => {
    const { sourceId } = await params;
    const body = (await req.json().catch(() => ({}))) as {
      status?: string;
      category?: string;
      name?: string;
      url?: string;
      reason?: string;
      specificity?: number;
      credibility?: number;
    };
    if (body.status && !["pending", "approved", "rejected", "paused", "dead"].includes(body.status)) {
      return fail("Unknown status.");
    }
    await Sources.update(sourceId, body as any);
    const updated = await Sources.get(sourceId);
    if (!updated) return fail("Source not found", 404);
    return ok(updated);
  });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string; sourceId: string }> }) {
  return guard(async () => {
    const { sourceId } = await params;
    await Sources.remove(sourceId);
    return ok({ removed: sourceId });
  });
}
