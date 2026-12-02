import { Actions } from "@/lib/db/repos";
import { guard, ok, fail, readId } from "@/lib/api";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    return ok(await Actions.list(id));
  });
}

/** Update an action's status/owner — the brief's action tracking. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    await readId(params);
    const body = (await req.json().catch(() => ({}))) as { actionId?: string; status?: string; owner?: string; priority?: string };
    if (!body.actionId) return fail("actionId is required.");
    if (body.status && !["open", "in_progress", "done"].includes(body.status)) return fail("Unknown status.");
    await Actions.update(body.actionId, body as any);
    return ok({ updated: body.actionId });
  });
}
