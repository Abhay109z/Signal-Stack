import { NextResponse } from "next/server";

/**
 * A single response envelope so the browser code never has to guess.
 * Every route returns `{ ok, data }` or `{ ok, error }`.
 */
export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status });
}

export function fail(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

/** Wrap a handler so an unexpected throw still answers with JSON, not HTML. */
export async function guard(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected server error";
    if (process.env.NODE_ENV !== "production") console.error("[api]", message);
    return fail(message, 500);
  }
}

/** Route params are async in Next 15. */
export async function readId(params: Promise<{ id: string }>): Promise<string> {
  return (await params).id;
}
