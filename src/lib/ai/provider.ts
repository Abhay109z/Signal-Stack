import { activeProvider, config, sleep } from "@/lib/config";

/**
 * Provider-agnostic LLM client.
 *
 * Everything the engine does — research, the interview, source discovery,
 * analysis, the brief — funnels through `chat()` / `chatJSON()`. Swapping from
 * Gemini to OpenRouter is purely an env change; no call sites move.
 */

export class LLMError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "LLMError";
    this.status = status;
  }
}

export interface ChatOptions {
  system?: string;
  prompt: string;
  json?: boolean;
  temperature?: number;
  maxTokens?: number;
  /** A hint used only in logs/errors, e.g. "interview", "discovery". */
  tag?: string;
}

/* ------------------------------------------------- rate limiting + retries */

// Free tiers are stingy. We keep a single global queue with a minimum gap
// between calls so we self-throttle instead of hammering into 429s.
const MIN_GAP_MS = Number(process.env.LLM_MIN_GAP_MS || 1500);
let lastCallAt = 0;
let chain: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = MIN_GAP_MS - (Date.now() - lastCallAt);
    if (wait > 0) await sleep(wait);
    lastCallAt = Date.now();
    return task();
  });
  // keep the chain alive even when a task rejects
  chain = run.catch(() => undefined);
  return run as Promise<T>;
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 4, tag = ""): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const e = err as LLMError;
      const retriable = e.status === 429 || e.status === 503 || e.status === 500 || e.status === 502 || e.status === 504 || !e.status;
      if (!retriable || i === attempts - 1) break;
      const backoff = 3000 * Math.pow(2, i); // 3s, 6s, 12s
      if (process.env.NODE_ENV !== "production") {
        console.warn(`[llm:${tag}] retry ${i + 1}/${attempts} after ${backoff}ms (${e.message})`);
      }
      await sleep(backoff);
    }
  }
  throw lastErr;
}

/* ------------------------------------------------------------- providers */

interface ProviderResult {
  text: string;
}

async function callGemini(o: ChatOptions): Promise<ProviderResult> {
  const model = config.geminiModel;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.geminiKey}`;
  const body = {
    systemInstruction: o.system ? { parts: [{ text: o.system }] } : undefined,
    contents: [{ role: "user", parts: [{ text: o.prompt }] }],
    generationConfig: {
      temperature: o.temperature ?? 0.4,
      maxOutputTokens: o.maxTokens ?? 4096,
      responseMimeType: o.json ? "application/json" : "text/plain",
    },
    safetySettings: [],
  };
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await safeText(res);
    throw new LLMError(`Gemini ${res.status}: ${detail.slice(0, 300)}`, res.status);
  }
  const data = (await res.json()) as any;
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.map((p: any) => p.text).join("").trim();
  if (!text) throw new LLMError(`Gemini returned no text (finishReason=${data?.candidates?.[0]?.finishReason})`);
  return { text };
}

async function callOpenAICompatible(o: ChatOptions, base: string, key: string, model: string, extraHeaders: Record<string, string> = {}): Promise<ProviderResult> {
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}`, ...extraHeaders },
    body: JSON.stringify({
      model,
      temperature: o.temperature ?? 0.4,
      max_tokens: o.maxTokens ?? 4096,
      response_format: o.json ? { type: "json_object" } : undefined,
      messages: [
        ...(o.system ? [{ role: "system", content: o.system }] : []),
        { role: "user", content: o.prompt },
      ],
    }),
  });
  if (!res.ok) {
    const detail = await safeText(res);
    throw new LLMError(`LLM ${res.status}: ${detail.slice(0, 300)}`, res.status);
  }
  const data = (await res.json()) as any;
  const text = (data?.choices?.[0]?.message?.content ?? "").trim();
  if (!text) throw new LLMError("Provider returned empty completion");
  return { text };
}

async function callAnthropic(o: ChatOptions): Promise<ProviderResult> {
  const model = process.env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest";
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": config.anthropicKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: o.maxTokens ?? 4096,
      temperature: o.temperature ?? 0.4,
      system: o.system,
      messages: [{ role: "user", content: o.prompt }],
    }),
  });
  if (!res.ok) {
    const detail = await safeText(res);
    throw new LLMError(`Anthropic ${res.status}: ${detail.slice(0, 300)}`, res.status);
  }
  const data = (await res.json()) as any;
  const text = (data?.content ?? []).map((c: any) => c.text ?? "").join("").trim();
  if (!text) throw new LLMError("Anthropic returned empty content");
  return { text };
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return "";
  }
}

/* --------------------------------------------------------------- public API */

export async function chat(o: ChatOptions): Promise<string> {
  const provider = activeProvider();
  if (!provider) {
    throw new LLMError(
      "No LLM provider configured. Add GEMINI_API_KEY (or OpenRouter/OpenAI/Anthropic) to .env.local.",
    );
  }
  return enqueue(() =>
    withRetry(async () => {
      switch (provider) {
        case "gemini":
          return (await callGemini(o)).text;
        case "openrouter":
          return (
            await callOpenAICompatible(
              o,
              "https://openrouter.ai/api/v1",
              config.openRouterKey,
              process.env.OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct:free",
              { "HTTP-Referer": "https://signal-stack.local", "X-Title": "Signal Stack" },
            )
          ).text;
        case "openai":
          return (
            await callOpenAICompatible(o, "https://api.openai.com/v1", config.openaiKey, process.env.OPENAI_MODEL || "gpt-4o-mini")
          ).text;
        case "anthropic":
          return (await callAnthropic(o)).text;
      }
    }, 4, o.tag),
  );
}

/** Pull the first JSON object/array out of a model reply, tolerating fences. */
export function extractJSON<T>(raw: string): T {
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const start = Math.min(...[text.indexOf("{"), text.indexOf("[")].filter((i) => i >= 0));
  const endObj = text.lastIndexOf("}");
  const endArr = text.lastIndexOf("]");
  const end = Math.max(endObj, endArr);
  if (start >= 0 && end > start) text = text.slice(start, end + 1);
  try {
    return JSON.parse(text) as T;
  } catch (err) {
    throw new LLMError(`Could not parse JSON from model output: ${(err as Error).message}`);
  }
}

export async function chatJSON<T>(o: ChatOptions): Promise<T> {
  // Some providers ignore json mode; we still pass it and parse defensively.
  const raw = await chat({ ...o, json: true, temperature: o.temperature ?? 0.3 });
  return extractJSON<T>(raw);
}

export function llmStatus() {
  return { provider: activeProvider(), ready: Boolean(activeProvider()) };
}
