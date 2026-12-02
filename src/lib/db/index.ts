import fs from "node:fs";
import path from "node:path";
import { config } from "@/lib/config";
import { INDEXES, SCHEMA_STATEMENTS } from "./schema";

/**
 * A tiny database facade shared by both engines.
 *
 * We lean on raw SQL (no ORM) because the query surface is small and this keeps
 * the SQLite and Postgres paths honest — there is exactly one place where the
 * two dialects can drift, and that is the `?` → `$n` placeholder swap below.
 */
export interface Queryable {
  all<T = any>(sql: string, params?: ReadonlyArray<unknown>): Promise<T[]>;
  get<T = any>(sql: string, params?: ReadonlyArray<unknown>): Promise<T | undefined>;
  run(sql: string, params?: ReadonlyArray<unknown>): Promise<void>;
  exec(sql: string): Promise<void>;
}

let cached: Queryable | null = null;

/** Rewrites `?` placeholders into Postgres `$1, $2, …` form. */
function toPgPlaceholders(sql: string): string {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

/**
 * better-sqlite3 is a native addon, so it only loads under Node. When the same
 * code runs under Bun (the scripts and worker are launched with `bun run`, and
 * `bun run dev` starts the server too), we swap in Bun's built-in SQLite driver
 * — the prepared-statement API is close enough that the facade is identical.
 */
async function createSqlite(): Promise<Queryable> {
  if (config.sqlitePath !== ":memory:") {
    fs.mkdirSync(path.dirname(path.resolve(config.sqlitePath)), { recursive: true });
  }

  const isBun = typeof (globalThis as any).Bun !== "undefined";
  let db: any;

  if (isBun) {
    // The specifier lives in a variable so the bundler never tries to resolve a
    // module that only exists at runtime under Bun.
    const specifier = "bun:sqlite";
    const mod: any = await import(/* webpackIgnore: true */ specifier);
    db = new (mod.Database ?? mod.default)(config.sqlitePath);
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA foreign_keys = ON;");
  } else {
    const { default: Database } = await import("better-sqlite3");
    db = new Database(config.sqlitePath);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
  }

  return {
    async all(sql, params = []) {
      return db.prepare(sql).all(...(params as any[])) as any;
    },
    async get(sql, params = []) {
      return db.prepare(sql).get(...(params as any[])) as any;
    },
    async run(sql, params = []) {
      db.prepare(sql).run(...(params as any[]));
    },
    async exec(sql) {
      db.exec(sql);
    },
  };
}

async function createPostgres(): Promise<Queryable> {
  const { default: postgres } = await import("postgres");
  const sql = postgres(config.databaseUrl, {
    max: 5,
    idle_timeout: 20,
    prepare: false, // Supabase pooler-friendly
  });
  return {
    async all(q, params = []) {
      return (await sql.unsafe(toPgPlaceholders(q), params as any[])) as any;
    },
    async get(q, params = []) {
      const rows = (await sql.unsafe(toPgPlaceholders(q), params as any[])) as any[];
      return rows[0];
    },
    async run(q, params = []) {
      await sql.unsafe(toPgPlaceholders(q), params as any[]);
    },
    async exec(q) {
      await sql.unsafe(q);
    },
  };
}

async function init(): Promise<Queryable> {
  const db = config.dbDriver === "postgres" ? await createPostgres() : await createSqlite();
  for (const stmt of SCHEMA_STATEMENTS) await db.exec(stmt);
  for (const stmt of INDEXES) await db.exec(stmt);
  return db;
}

/** Returns the shared connection, creating and migrating it on first use. */
export async function getDB(): Promise<Queryable> {
  if (cached) return cached;
  const g = globalThis as any;
  if (g.__signalStackDB) {
    cached = g.__signalStackDB as Queryable;
    return cached;
  }
  cached = await init();
  g.__signalStackDB = cached;
  return cached;
}

export const dbReady: Promise<void> = getDB().then(() => undefined);
