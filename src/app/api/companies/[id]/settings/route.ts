import { Companies } from "@/lib/db/repos";
import { guard, ok, fail, readId } from "@/lib/api";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    return ok(await Companies.getSettings(id));
  });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const patch = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const clean: Record<string, unknown> = {};
    // Only accept the known settings keys; anything else is ignored.
    for (const key of ["briefing_time", "timezone", "weekly_frequency_days", "source_refresh_days", "monthly_audit_day", "crawl_depth"]) {
      if (key in patch) clean[key] = patch[key];
    }
    if (!Object.keys(clean).length) return fail("Nothing to update.");
    const merged = await Companies.saveSettings(id, clean as any);
    return ok(merged);
  });
}
