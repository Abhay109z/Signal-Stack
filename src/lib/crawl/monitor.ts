import { newId, nowISO, sha256, truncate } from "@/lib/config";
import { Items, Sources } from "@/lib/db/repos";
import type { Source } from "@/lib/types";
import { fetchText } from "./http";
import { checkRobots } from "./robots";
import { extractArticle, looksLikeFeed, parseFeed } from "./extract";

export interface MonitorResult {
  sourceId: string;
  found: number;
  added: number;
  httpStatus: number | null;
  health: "healthy" | "flaky" | "dead";
  error?: string;
}

const FEED_LIMIT = 15;

/**
 * Visit one source, pull whatever is new, store it as evidence, and update the
 * source's health. Dedup is content-hash based so re-running is idempotent.
 */
export async function monitorSource(companyId: string, source: Source): Promise<MonitorResult> {
  const decision = await checkRobots(source.url);
  if (!decision.allowed) {
    await Sources.update(source.id, {
      last_checked_at: nowISO(),
      health: "dead",
      last_error: `robots.txt: ${decision.reason}`,
      consecutive_failures: (source.consecutive_failures ?? 0) + 1,
    });
    return { sourceId: source.id, found: 0, added: 0, httpStatus: null, health: "dead", error: decision.reason };
  }

  const res = await fetchText(source.url);
  if (!res.ok) {
    const failures = (source.consecutive_failures ?? 0) + 1;
    await Sources.update(source.id, {
      last_checked_at: nowISO(),
      last_http_status: res.status || null,
      health: failures >= 3 ? "dead" : "flaky",
      last_error: res.error || `HTTP ${res.status}`,
      consecutive_failures: failures,
    });
    return {
      sourceId: source.id,
      found: 0,
      added: 0,
      httpStatus: res.status || null,
      health: failures >= 3 ? "dead" : "flaky",
      error: res.error || `HTTP ${res.status}`,
    };
  }

  const isFeed = looksLikeFeed(res.finalUrl, res.contentType, res.body);
  let added = 0;
  let found = 0;

  if (isFeed) {
    const entries = parseFeed(res.body, res.finalUrl).slice(0, FEED_LIMIT);
    found = entries.length;
    for (const e of entries) {
      if (!e.url) continue;
      const hash = sha256(`${source.id}|${e.url}|${e.title}`);
      if (await Items.existsByHash(companyId, hash, e.url)) continue;
      await Items.add({
        company_id: companyId,
        source_id: source.id,
        category: source.category,
        title: truncate(e.title, 200),
        url: e.url,
        author: null,
        published_at: e.publishedAt,
        discovered_at: nowISO(),
        content_hash: hash,
        evidence: truncate(e.summary || e.title, 700),
        raw_text: truncate(e.summary || "", 4000),
        duplicate_of: null,
      });
      added++;
    }
  } else {
    const article = extractArticle(res.body, res.finalUrl);
    found = 1;
    const hash = sha256(`${source.id}|${res.finalUrl}|${article.title}|${article.text.slice(0, 2000)}`);
    if (!(await Items.existsByHash(companyId, hash, res.finalUrl))) {
      await Items.add({
        company_id: companyId,
        source_id: source.id,
        category: source.category,
        title: truncate(article.title, 200),
        url: res.finalUrl,
        author: null,
        published_at: article.publishedAt,
        discovered_at: nowISO(),
        content_hash: hash,
        evidence: article.evidence || truncate(article.text, 600),
        raw_text: truncate(article.text, 6000),
        duplicate_of: null,
      });
      added++;
    }
  }

  await Sources.update(source.id, {
    last_checked_at: nowISO(),
    last_http_status: res.status,
    health: "healthy",
    last_error: null,
    consecutive_failures: 0,
    items_seen: (source.items_seen ?? 0) + added,
    last_item_at: added > 0 ? nowISO() : source.last_item_at,
  });

  return { sourceId: source.id, found, added, httpStatus: res.status, health: "healthy" };
}

/** Probe a URL without storing anything — used during source discovery. */
export async function probeUrl(url: string): Promise<{ ok: boolean; status: number; isFeed: boolean; title: string; error?: string }> {
  const decision = await checkRobots(url);
  if (!decision.allowed) return { ok: false, status: 0, isFeed: false, title: "", error: `robots: ${decision.reason}` };
  const res = await fetchText(url, { timeoutMs: 12000 });
  if (!res.ok) return { ok: false, status: res.status, isFeed: false, title: "", error: res.error || `HTTP ${res.status}` };
  const isFeed = looksLikeFeed(res.finalUrl, res.contentType, res.body);
  let title = "";
  try {
    if (isFeed) title = parseFeed(res.body, res.finalUrl)[0]?.title || "";
    else title = extractArticle(res.body, res.finalUrl).title;
  } catch {
    /* title is cosmetic */
  }
  return { ok: true, status: res.status, isFeed, title };
}
