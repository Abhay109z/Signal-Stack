import { Sources } from "@/lib/db/repos";
import { monitorSources } from "@/lib/pipeline";
import { normalizeUrl } from "@/lib/config";
import { guard, ok, fail, readId } from "@/lib/api";
import type { SourceCategory, SourceType } from "@/lib/types";
import { CATEGORIES } from "@/lib/types";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const url = new URL(req.url);
    const category = url.searchParams.get("category") ?? undefined;
    const status = url.searchParams.get("status") ?? undefined;
    const sources = await Sources.list(id, { category, status });
    return ok(sources);
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      sourceId?: string;
      sourceIds?: string[];
      name?: string;
      url?: string;
      category?: SourceCategory;
      type?: SourceType;
      reason?: string;
      specificity?: number;
      credibility?: number;
    };

    // "Run now" from the Source Manager — crawls the given sources immediately.
    if (body.action === "monitor") {
      const ids = body.sourceIds?.length ? body.sourceIds : body.sourceId ? [body.sourceId] : [];
      if (!ids.length) return fail("Pick at least one source to check.");
      const results = await monitorSources(id, ids);
      return ok({ results });
    }

    // Add a source by hand.
    if (!body.name || !body.url) return fail("Source name and URL are required.");
    if (body.category && !CATEGORIES.includes(body.category)) return fail("Unknown category.");

    const added = await Sources.addMany(id, [
      {
        name: body.name.trim(),
        url: normalizeUrl(body.url.trim()),
        category: body.category ?? "market",
        type: body.type ?? "html",
        reason: body.reason?.trim() || "Added manually by the user.",
        specificity: clampInt(body.specificity),
        credibility: clampInt(body.credibility),
        status: "approved",
        discovery_method: "manual",
        health: "unknown",
        last_checked_at: null,
        last_http_status: null,
        last_error: null,
        last_item_at: null,
        consecutive_failures: 0,
        items_seen: 0,
      },
    ]);
    if (!added) return fail("That URL is already in the stack.", 409);
    return ok({ added }, 201);
  });
}

function clampInt(n: unknown, def = 3): number {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.max(1, Math.min(5, v)) : def;
}
