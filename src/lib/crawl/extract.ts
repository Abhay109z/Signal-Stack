import * as cheerio from "cheerio";
import { XMLParser } from "fast-xml-parser";
import { cleanText, hostOf, normalizeUrl, truncate } from "@/lib/config";

/** Turn a page or a feed into a clean list of "things that were published". */

export interface FeedEntry {
  title: string;
  url: string | null;
  publishedAt: string | null;
  summary: string;
}

export interface Article {
  title: string;
  text: string;
  evidence: string;
  publishedAt: string | null;
  links: string[];
  feedUrls: string[];
}

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  cdataPropName: "__cdata",
  trimValues: true,
  parseTagValue: false,
});

function asText(node: unknown): string {
  if (node == null) return "";
  if (typeof node === "string") return node;
  if (typeof node === "number" || typeof node === "boolean") return String(node);
  if (typeof node === "object") {
    const o = node as any;
    if (o.__cdata != null) return String(o.__cdata);
    if (o["#text"] != null) return String(o["#text"]);
  }
  return "";
}

function toArray<T>(v: T | T[] | undefined): T[] {
  if (v == null) return [];
  return Array.isArray(v) ? v : [v];
}

function abs(url: string | undefined, base: string): string | null {
  if (!url) return null;
  try {
    return normalizeUrl(new URL(url, base).toString());
  } catch {
    return null;
  }
}

export function looksLikeFeed(url: string, contentType: string, body: string): boolean {
  if (/xml|rss|atom/i.test(contentType)) return true;
  if (/(\.rss|\.xml|\/feed|\/rss|feeds\/|\?feed=)/i.test(url)) return true;
  const head = body.slice(0, 700).toLowerCase();
  return head.includes("<rss") || head.includes("<feed") || head.includes("<rdf:rdf");
}

/** Parse RSS 2.0, Atom, or RDF feeds into a uniform list. */
export function parseFeed(feedBody: string, baseUrl: string): FeedEntry[] {
  let doc: any;
  try {
    doc = xml.parse(feedBody);
  } catch {
    return [];
  }

  const entries: FeedEntry[] = [];

  const rssItems =
    doc?.rss?.channel?.item ??
    doc?.["rdf:RDF"]?.item ??
    doc?.RDF?.item ??
    null;

  for (const it of toArray(rssItems)) {
    const link = abs(asText(it.link) || it.link?.["@_href"], baseUrl);
    entries.push({
      title: cleanText(asText(it.title)) || "(untitled)",
      url: link,
      publishedAt: normaliseDate(asText(it.pubDate) || asText(it?.["dc:date"]) || asText(it.date)),
      summary: cleanText(
        asText(it.description) || asText(it?.["content:encoded"]) || asText(it.summary) || "",
      ),
    });
  }

  const atomEntries = doc?.feed?.entry;
  for (const it of toArray(atomEntries)) {
    const linkNode = toArray(it.link);
    const alt = linkNode.find((l: any) => l?.["@_rel"] === "alternate") ?? linkNode[0];
    entries.push({
      title: cleanText(asText(it.title)) || "(untitled)",
      url: abs(alt?.["@_href"] || asText(alt), baseUrl),
      publishedAt: normaliseDate(asText(it.published) || asText(it.updated)),
      summary: cleanText(asText(it.summary) || asText(it.content) || ""),
    });
  }

  return entries.filter((e) => e.title && e.title !== "(untitled)" || e.summary);
}

export function normaliseDate(input: string | null | undefined): string | null {
  if (!input) return null;
  const t = Date.parse(input);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** Extract readable article text, a dated snippet, and outbound links. */
export function extractArticle(html: string, url: string): Article {
  const $ = cheerio.load(html);

  const title =
    cleanText($('meta[property="og:title"]').attr("content") || "") ||
    cleanText($("title").first().text()) ||
    cleanText($("h1").first().text()) ||
    hostOf(url);

  const publishedAt = normaliseDate(
    $('meta[property="article:published_time"]').attr("content") ||
      $('meta[name="pubdate"]').attr("content") ||
      $('meta[name="publishdate"]').attr("content") ||
      $("time[datetime]").first().attr("datetime") ||
      $('meta[property="og:updated_time"]').attr("content") ||
      null,
  );

  $("script, style, noscript, svg, iframe, nav, footer, header, aside, form, template").remove();

  const scope = $("article").first().length ? $("article").first() : $("main").first().length ? $("main").first() : $("body");
  const text = cleanText(scope.text()).replace(/\s{2,}/g, " ");

  const links: string[] = [];
  $("a[href]").each((_, el) => {
    const href = abs($(el).attr("href"), url);
    if (href && !links.includes(href)) links.push(href);
  });

  const feedUrls: string[] = [];
  $('link[rel="alternate"]').each((_, el) => {
    const type = ($(el).attr("type") || "").toLowerCase();
    if (type.includes("rss") || type.includes("atom") || type.includes("xml")) {
      const href = abs($(el).attr("href"), url);
      if (href && !feedUrls.includes(href)) feedUrls.push(href);
    }
  });

  return {
    title,
    text,
    evidence: truncate(text, 600),
    publishedAt,
    links: links.slice(0, 60),
    feedUrls: feedUrls.slice(0, 5),
  };
}
