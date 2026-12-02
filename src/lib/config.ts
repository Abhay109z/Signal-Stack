import crypto from "node:crypto";

/**
 * Driver resolution. An explicit DB_DRIVER always wins. Otherwise a connection
 * string means Postgres — serverless hosts have no writable disk, so a
 * DATABASE_URL that never gets used would be a silent production failure.
 */
function resolveDbDriver(): "sqlite" | "postgres" {
  const explicit = (process.env.DB_DRIVER || "").toLowerCase();
  if (explicit === "postgres" || explicit === "sqlite") return explicit;
  return process.env.DATABASE_URL ? "postgres" : "sqlite";
}

/** Environment access with sane local defaults. Never throws in dev. */
export const config = {
  llmProvider: (process.env.LLM_PROVIDER || "").toLowerCase(),
  geminiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-2.0-flash",
  openRouterKey: process.env.OPEN_ROUTER_API_KEY || process.env.OPENROUTER_API_KEY || "",
  openaiKey: process.env.OPENAI_API_KEY || "",
  anthropicKey: process.env.ANTHROPIC_API_KEY || "",

  dbDriver: resolveDbDriver(),
  sqlitePath: process.env.SQLITE_PATH || "./data/signal-stack.db",
  databaseUrl: process.env.DATABASE_URL || "",

  enableScheduler: process.env.ENABLE_SCHEDULER === "true",
  cronSecret: process.env.CRON_SECRET || "",

  userAgent:
    process.env.CRAWL_USER_AGENT ||
    "SignalStackBot/1.0 (+https://github.com/signal-stack)",
  minDelayMs: Number(process.env.CRAWL_MIN_DELAY_MS || 1200),
  timeoutMs: Number(process.env.CRAWL_TIMEOUT_MS || 15000),
};

export function hasLLM(): boolean {
  return Boolean(
    config.geminiKey || config.openRouterKey || config.openaiKey || config.anthropicKey,
  );
}

/** Which provider will actually be used, following explicit choice then autodetect. */
export function activeProvider(): "gemini" | "openrouter" | "openai" | "anthropic" | null {
  const order: Array<[string, string, boolean]> = [
    ["gemini", config.geminiKey, true],
    ["openrouter", config.openRouterKey, true],
    ["openai", config.openaiKey, true],
    ["anthropic", config.anthropicKey, true],
  ];
  if (config.llmProvider) {
    const hit = order.find(([n]) => n === config.llmProvider);
    if (hit && hit[2]) return hit[0] as any;
  }
  const auto = order.find(([, key]) => key);
  return auto ? (auto[0] as any) : null;
}

export function newId(prefix = ""): string {
  return (prefix ? prefix + "_" : "") + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
}

export function sha256(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function nowISO(): string {
  return new Date().toISOString();
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

/** Best-effort URL normaliser; drops tracking params and fragments. */
export function normalizeUrl(input: string): string {
  try {
    const u = new URL(input.trim());
    u.hash = "";
    const drop = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid"];
    drop.forEach((k) => u.searchParams.delete(k));
    if (u.pathname !== "/") u.pathname = u.pathname.replace(/\/+$/, "");
    return u.toString();
  } catch {
    return input.trim();
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

/** Strip HTML/entities from a fragment so evidence snippets stay readable. */
export function cleanText(s: string): string {
  return s
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function truncate(s: string, n: number): string {
  const t = (s || "").trim();
  return t.length <= n ? t : t.slice(0, n - 1).trimEnd() + "…";
}
