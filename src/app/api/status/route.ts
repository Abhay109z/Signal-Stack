import { config, activeProvider, hasLLM } from "@/lib/config";
import { ok } from "@/lib/api";

/** Small health probe the settings page shows so the user knows what is wired up. */
export async function GET() {
  return ok({
    llm: { provider: activeProvider(), configured: hasLLM() },
    db: { driver: config.dbDriver, postgres: Boolean(config.databaseUrl) },
    scheduler: config.enableScheduler,
  });
}
