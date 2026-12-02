import { Companies, Profiles, Stats, Sources } from "@/lib/db/repos";
import { guard, ok, fail, readId } from "@/lib/api";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const company = await Companies.get(id);
    if (!company) return fail("Company not found", 404);
    const [profile, settings, stats, sources] = await Promise.all([
      Profiles.get(id),
      Companies.getSettings(id),
      Stats.forCompany(id),
      Sources.list(id),
    ]);
    return ok({
      company,
      profile: profile ?? null,
      settings,
      stats,
      sourceCounts: {
        approved: sources.filter((s) => s.status === "approved").length,
        pending: sources.filter((s) => s.status === "pending").length,
      },
    });
  });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    await Companies.remove(id);
    return ok({ removed: id });
  });
}
