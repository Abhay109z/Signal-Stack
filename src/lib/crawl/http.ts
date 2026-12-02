import { config, hostOf, sleep } from "@/lib/config";

/**
 * Small polite fetcher. One shared rate-limiter per host + a hard timeout.
 * We never set credentials, never follow auth, and we advertise who we are.
 */

export interface FetchResult {
  ok: boolean;
  status: number;
  finalUrl: string;
  contentType: string;
  body: string;
  error?: string;
}

const hostLastCall = new Map<string, number>();

async function respectHost(host: string) {
  const last = hostLastCall.get(host) ?? 0;
  const gap = config.minDelayMs - (Date.now() - last);
  if (gap > 0) await sleep(gap);
  hostLastCall.set(host, Date.now());
}

export async function fetchText(
  url: string,
  opts: { timeoutMs?: number; headers?: Record<string, string>; retries?: number } = {},
): Promise<FetchResult> {
  const host = hostOf(url);
  const retries = opts.retries ?? 2;
  const timeoutMs = opts.timeoutMs ?? config.timeoutMs;

  let last: FetchResult = { ok: false, status: 0, finalUrl: url, contentType: "", body: "", error: "no attempt" };

  for (let attempt = 0; attempt <= retries; attempt++) {
    await respectHost(host);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        redirect: "follow",
        signal: controller.signal,
        headers: {
          "user-agent": config.userAgent,
          accept: "text/html,application/xhtml+xml,application/xml,application/rss+xml,application/atom+xml,text/plain,*/*",
          "accept-language": "en-US,en;q=0.9",
          ...opts.headers,
        },
      });
      const body = await res.text();
      last = {
        ok: res.ok,
        status: res.status,
        finalUrl: res.url || url,
        contentType: res.headers.get("content-type") || "",
        body,
      };

      // Being asked to slow down is not a failure — wait, then try again. We
      // honour Retry-After when the host sends it, and cap the wait so a hostile
      // header can't stall a run.
      if ((res.status === 429 || res.status === 503) && attempt < retries) {
        const retryAfter = parseInt(res.headers.get("retry-after") || "", 10);
        const wait = Number.isFinite(retryAfter) ? Math.min(retryAfter * 1000, 10_000) : 1500 * (attempt + 1);
        await sleep(wait);
        continue;
      }
      return last;
    } catch (err) {
      last = {
        ok: false,
        status: 0,
        finalUrl: url,
        contentType: "",
        body: "",
        error: (err as Error).name === "AbortError" ? "timeout" : (err as Error).message,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return last;
}
