import { hostOf } from "@/lib/config";
import { fetchText } from "./http";

/**
 * Minimal robots.txt handling. We respect Disallow rules for our user-agent
 * (falling back to `*`) and honour Crawl-delay. Nothing clever — just enough to
 * stay on the right side of the sites we monitor.
 */

interface Rule {
  path: string;
  allow: boolean;
}
interface RobotsFile {
  rules: Rule[];
  crawlDelayMs?: number;
  fetchedAt: number;
}

const cache = new Map<string, RobotsFile | null>();
const TTL_MS = 6 * 60 * 60 * 1000;

function parseRobots(txt: string, uaToken: string): RobotsFile {
  const lines = txt.split(/\r?\n/);
  const groups: { agents: string[]; rules: Rule[]; delay?: number }[] = [];
  let current: { agents: string[]; rules: Rule[]; delay?: number } | null = null;
  let lastWasAgent = false;

  for (const raw of lines) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const [keyRaw, ...rest] = line.split(":");
    const key = keyRaw.trim().toLowerCase();
    const value = rest.join(":").trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (key === "disallow" && current) {
      if (value) current.rules.push({ path: value, allow: false });
      lastWasAgent = false;
    } else if (key === "allow" && current) {
      if (value) current.rules.push({ path: value, allow: true });
      lastWasAgent = false;
    } else if (key === "crawl-delay" && current) {
      const n = Number(value);
      if (!Number.isNaN(n)) current.delay = n * 1000;
      lastWasAgent = false;
    }
  }

  const token = uaToken.toLowerCase();
  const match =
    groups.find((g) => g.agents.some((a) => a !== "*" && token.includes(a))) ||
    groups.find((g) => g.agents.includes("*"));

  return { rules: match?.rules ?? [], crawlDelayMs: match?.delay, fetchedAt: Date.now() };
}

async function load(host: string): Promise<RobotsFile | null> {
  const hit = cache.get(host);
  if (hit !== undefined && Date.now() - (hit?.fetchedAt ?? 0) < TTL_MS) return hit;

  const res = await fetchText(`https://${host}/robots.txt`, { timeoutMs: 8000 });
  let file: RobotsFile | null = null;
  if (res.ok && res.status === 200 && res.body.length < 512 * 1024) {
    file = parseRobots(res.body, "signalstackbot");
  }
  cache.set(host, file);
  return file;
}

export interface RobotsDecision {
  allowed: boolean;
  crawlDelayMs?: number;
  reason: string;
}

export async function checkRobots(url: string): Promise<RobotsDecision> {
  const host = hostOf(url);
  if (!host) return { allowed: false, reason: "invalid host" };

  const file = await load(host);
  if (!file) return { allowed: true, reason: "no robots.txt (allowed)" };

  let pathname = "/";
  try {
    pathname = new URL(url).pathname || "/";
  } catch {
    return { allowed: false, reason: "invalid url" };
  }

  // Longest matching rule wins; ties go to allow (Google's convention).
  let best: Rule | null = null;
  for (const rule of file.rules) {
    const pattern = rule.path.endsWith("*") ? rule.path.slice(0, -1) : rule.path;
    if (pathname.startsWith(pattern)) {
      if (!best || pattern.length > best.path.replace(/\*$/, "").length) best = rule;
      else if (best && pattern.length === best.path.replace(/\*$/, "").length && rule.allow) best = rule;
    }
  }

  if (best && !best.allow) return { allowed: false, crawlDelayMs: file.crawlDelayMs, reason: `robots disallows ${pathname}` };
  return { allowed: true, crawlDelayMs: file.crawlDelayMs, reason: "allowed" };
}

export function clearRobotsCache() {
  cache.clear();
}
