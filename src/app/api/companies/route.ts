import { Companies, Stats } from "@/lib/db/repos";
import { createCompany } from "@/lib/pipeline";
import { guard, ok, fail } from "@/lib/api";

export async function GET() {
  return guard(async () => {
    const companies = await Companies.list();
    const withStats = await Promise.all(
      companies.map(async (c) => ({ ...c, stats: await Stats.forCompany(c.id) })),
    );
    return ok(withStats);
  });
}

export async function POST(req: Request) {
  return guard(async () => {
    const body = (await req.json().catch(() => ({}))) as { name?: string; website?: string };
    const name = (body.name || "").trim();
    const website = (body.website || "").trim();
    if (!name) return fail("A company name is required.");
    if (!website) return fail("A website is required — it is the starting point for research.");

    const result = await createCompany({ name, website });
    return ok(result, 201);
  });
}
