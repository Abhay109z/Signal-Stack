import { getDB } from "./index";
import { newId, nowISO } from "@/lib/config";
import {
  DEFAULT_SETTINGS,
  type ActionItem,
  type Brief,
  type Company,
  type CompanyProfile,
  type CompanySettings,
  type Competitor,
  type IntelligenceItem,
  type InterviewQuestion,
  type ScheduleRun,
  type Signal,
  type Source,
} from "@/lib/types";

/* ------------------------------------------------------------------ helpers */

function json<T>(v: string | null | undefined, fallback: T): T {
  if (!v) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}
const s = (v: unknown) => JSON.stringify(v ?? []);

/* ------------------------------------------------------------- companies */

export const Companies = {
  async create(input: { name: string; website: string; industry?: string | null; summary?: string | null }) {
    const db = await getDB();
    const id = newId("co");
    const ts = nowISO();
    await db.run(
      `INSERT INTO companies (id,name,website,industry,summary,settings,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      [id, input.name, input.website, input.industry ?? null, input.summary ?? null, JSON.stringify(DEFAULT_SETTINGS), ts, ts],
    );
    return (await Companies.get(id))!;
  },

  async list(): Promise<Company[]> {
    const db = await getDB();
    return db.all<Company>(`SELECT * FROM companies ORDER BY created_at DESC`);
  },

  async get(id: string): Promise<Company | undefined> {
    const db = await getDB();
    return db.get<Company>(`SELECT * FROM companies WHERE id = ?`, [id]);
  },

  async update(id: string, patch: Partial<Company>) {
    const db = await getDB();
    const fields = ["name", "website", "industry", "summary"].filter((k) => k in patch);
    if (!fields.length) return;
    const sets = fields.map((f) => `${f} = ?`).join(", ");
    await db.run(`UPDATE companies SET ${sets}, updated_at = ? WHERE id = ?`, [
      ...fields.map((f) => (patch as any)[f]),
      nowISO(),
      id,
    ]);
  },

  async getSettings(id: string): Promise<CompanySettings> {
    const row = await Companies.get(id);
    return { ...DEFAULT_SETTINGS, ...json<Partial<CompanySettings>>(row?.settings, {}) };
  },

  async saveSettings(id: string, patch: Partial<CompanySettings>) {
    const db = await getDB();
    const merged = { ...(await Companies.getSettings(id)), ...patch };
    await db.run(`UPDATE companies SET settings = ?, updated_at = ? WHERE id = ?`, [JSON.stringify(merged), nowISO(), id]);
    return merged;
  },

  async remove(id: string) {
    const db = await getDB();
    const tables = [
      "profiles",
      "interview_questions",
      "sources",
      "competitors",
      "crawl_runs",
      "items",
      "signals",
      "briefs",
      "schedule_runs",
      "actions",
      "uploads",
      "audit_findings",
    ];
    for (const t of tables) await db.run(`DELETE FROM ${t} WHERE company_id = ?`, [id]);
    await db.run(`DELETE FROM companies WHERE id = ?`, [id]);
  },
};

/* --------------------------------------------------------------- profile */

const PROFILE_ARRAY_FIELDS = [
  "products",
  "customer_segments",
  "verified_facts",
  "assumptions",
  "revenue_streams",
  "competitors",
  "growth_priorities",
  "key_risks",
  "decision_goals",
] as const;

export const Profiles = {
  async get(companyId: string): Promise<CompanyProfile | undefined> {
    const db = await getDB();
    const row = await db.get<any>(`SELECT * FROM profiles WHERE company_id = ?`, [companyId]);
    if (!row) return undefined;
    const out: any = { ...row };
    for (const f of PROFILE_ARRAY_FIELDS) out[f] = json(row[f], []);
    return out as CompanyProfile;
  },

  async upsert(companyId: string, patch: Partial<CompanyProfile>) {
    const db = await getDB();
    const existing = await db.get<any>(`SELECT * FROM profiles WHERE company_id = ?`, [companyId]);
    const cols = [
      "one_liner",
      "business_model",
      "products",
      "customer_segments",
      "positioning",
      "verified_facts",
      "assumptions",
      "revenue_streams",
      "competitors",
      "growth_priorities",
      "key_risks",
      "decision_goals",
      "geography",
      "raw_research",
    ] as const;

    const vals: any[] = [];
    const packed: Record<string, any> = {};
    for (const c of cols) {
      if (!(c in patch)) continue;
      const v = (patch as any)[c];
      packed[c] = (PROFILE_ARRAY_FIELDS as readonly string[]).includes(c) ? s(v) : v ?? null;
    }

    if (!existing) {
      const ids = ["company_id", ...cols, "updated_at"];
      const placeholders = ids.map(() => "?").join(",");
      vals.push(companyId, ...cols.map((c) => packed[c] ?? (c in packed ? packed[c] : null)), nowISO());
      await db.run(`INSERT INTO profiles (${ids.join(",")}) VALUES (${placeholders})`, vals);
      return;
    }

    const keys = Object.keys(packed);
    if (!keys.length) return;
    const sets = keys.map((k) => `${k} = ?`).join(", ");
    await db.run(`UPDATE profiles SET ${sets}, updated_at = ? WHERE company_id = ?`, [
      ...keys.map((k) => packed[k]),
      nowISO(),
      companyId,
    ]);
  },
};

/* --------------------------------------------------------------- sources */

export const Sources = {
  async list(companyId: string, filter?: { category?: string; status?: string }): Promise<Source[]> {
    const db = await getDB();
    const where = ["company_id = ?"];
    const params: any[] = [companyId];
    if (filter?.category) {
      where.push("category = ?");
      params.push(filter.category);
    }
    if (filter?.status) {
      where.push("status = ?");
      params.push(filter.status);
    }
    return db.all<Source>(`SELECT * FROM sources WHERE ${where.join(" AND ")} ORDER BY category, name`, params);
  },

  async approved(companyId: string): Promise<Source[]> {
    const db = await getDB();
    return db.all<Source>(`SELECT * FROM sources WHERE company_id = ? AND status = 'approved' ORDER BY category, name`, [
      companyId,
    ]);
  },

  async get(id: string): Promise<Source | undefined> {
    const db = await getDB();
    return db.get<Source>(`SELECT * FROM sources WHERE id = ?`, [id]);
  },

  /** Insert discovered candidates, skipping ones whose URL we already track. */
  async addMany(companyId: string, rows: Omit<Source, "id" | "company_id" | "created_at" | "updated_at">[]) {
    const db = await getDB();
    const existing = await db.all<{ url: string }>(`SELECT url FROM sources WHERE company_id = ?`, [companyId]);
    const seen = new Set(existing.map((r) => r.url));
    const ts = nowISO();
    let added = 0;
    for (const r of rows) {
      if (seen.has(r.url)) continue;
      seen.add(r.url);
      await db.run(
        `INSERT INTO sources (id,company_id,category,name,url,type,reason,specificity,credibility,status,discovery_method,health,consecutive_failures,items_seen,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          newId("src"),
          companyId,
          r.category,
          r.name,
          r.url,
          r.type,
          r.reason,
          r.specificity,
          r.credibility,
          r.status,
          r.discovery_method,
          "unknown",
          0,
          0,
          ts,
          ts,
        ],
      );
      added++;
    }
    return added;
  },

  async update(id: string, patch: Partial<Source>) {
    const db = await getDB();
    const allowed = [
      "name",
      "url",
      "type",
      "reason",
      "specificity",
      "credibility",
      "status",
      "health",
      "last_checked_at",
      "last_http_status",
      "last_error",
      "last_item_at",
      "consecutive_failures",
      "items_seen",
      "category",
    ];
    const keys = allowed.filter((k) => k in patch);
    if (!keys.length) return;
    const sets = keys.map((k) => `${k} = ?`).join(", ");
    await db.run(`UPDATE sources SET ${sets}, updated_at = ? WHERE id = ?`, [
      ...keys.map((k) => (patch as any)[k]),
      nowISO(),
      id,
    ]);
  },

  async remove(id: string) {
    const db = await getDB();
    await db.run(`DELETE FROM sources WHERE id = ?`, [id]);
  },
};

/* ------------------------------------------------------------ competitors */

export const Competitors = {
  async list(companyId: string): Promise<Competitor[]> {
    const db = await getDB();
    return db.all<Competitor>(`SELECT * FROM competitors WHERE company_id = ? ORDER BY name`, [companyId]);
  },

  async replaceAll(companyId: string, rows: Omit<Competitor, "id" | "company_id" | "created_at">[]) {
    const db = await getDB();
    await db.run(`DELETE FROM competitors WHERE company_id = ?`, [companyId]);
    for (const r of rows) {
      await db.run(
        `INSERT INTO competitors (id,company_id,name,website,kind,positioning,why_relevant,watch_for,created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [newId("cmp"), companyId, r.name, r.website ?? null, r.kind ?? null, r.positioning ?? null, r.why_relevant ?? null, r.watch_for ?? null, nowISO()],
      );
    }
  },

  async remove(id: string) {
    const db = await getDB();
    await db.run(`DELETE FROM competitors WHERE id = ?`, [id]);
  },
};

/* -------------------------------------------------------------- interview */

export const Questions = {
  async list(companyId: string): Promise<InterviewQuestion[]> {
    const db = await getDB();
    return db.all<InterviewQuestion>(
      `SELECT * FROM interview_questions WHERE company_id = ? ORDER BY order_index ASC, created_at ASC`,
      [companyId],
    );
  },

  async addMany(companyId: string, rows: { area: string; question: string; rationale?: string; is_followup?: number; parent_id?: string }[]) {
    const db = await getDB();
    const current = await db.get<{ maxIdx: number | null }>(
      `SELECT MAX(order_index) AS maxIdx FROM interview_questions WHERE company_id = ?`,
      [companyId],
    );
    let idx = (current?.maxIdx ?? -1) + 1;
    const created: string[] = [];
    for (const r of rows) {
      const id = newId("q");
      created.push(id);
      await db.run(
        `INSERT INTO interview_questions (id,company_id,order_index,area,question,rationale,skipped,is_followup,parent_id,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [id, companyId, idx++, r.area, r.question, r.rationale ?? null, 0, r.is_followup ?? 0, r.parent_id ?? null, nowISO()],
      );
    }
    return created;
  },

  async update(id: string, patch: Partial<InterviewQuestion>) {
    const db = await getDB();
    const keys = ["question", "answer", "skipped", "area", "rationale", "order_index"].filter((k) => k in patch);
    if (!keys.length) return;
    const sets = keys.map((k) => `${k} = ?`).join(", ");
    await db.run(`UPDATE interview_questions SET ${sets} WHERE id = ?`, [...keys.map((k) => (patch as any)[k]), id]);
  },

  /** Insert a single question (used for follow-ups that inherit the parent's order). */
  async insert(
    companyId: string,
    row: { area: string; question: string; rationale?: string; order_index: number; is_followup?: number; parent_id?: string },
  ): Promise<string> {
    const db = await getDB();
    const id = newId("q");
    await db.run(
      `INSERT INTO interview_questions (id,company_id,order_index,area,question,rationale,skipped,is_followup,parent_id,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [id, companyId, row.order_index, row.area, row.question, row.rationale ?? null, 0, row.is_followup ?? 0, row.parent_id ?? null, nowISO()],
    );
    return id;
  },

  async clear(companyId: string) {
    const db = await getDB();
    await db.run(`DELETE FROM interview_questions WHERE company_id = ?`, [companyId]);
  },
};

/* ------------------------------------------------------------------ items */

export const Items = {
  async add(item: Omit<IntelligenceItem, "id">): Promise<string> {
    const db = await getDB();
    const id = newId("itm");
    await db.run(
      `INSERT INTO items (id,company_id,source_id,category,title,url,author,published_at,discovered_at,content_hash,evidence,raw_text,duplicate_of)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        id,
        item.company_id,
        item.source_id,
        item.category,
        item.title,
        item.url,
        item.author,
        item.published_at,
        item.discovered_at,
        item.content_hash,
        item.evidence,
        item.raw_text,
        item.duplicate_of,
      ],
    );
    return id;
  },

  async existsByHash(companyId: string, hash: string, url?: string | null): Promise<boolean> {
    const db = await getDB();
    const row = await db.get(
      `SELECT id FROM items WHERE company_id = ? AND (content_hash = ? OR url = ?) LIMIT 1`,
      [companyId, hash, url ?? "__none__"],
    );
    return Boolean(row);
  },

  async list(companyId: string, limit = 200): Promise<IntelligenceItem[]> {
    const db = await getDB();
    return db.all<IntelligenceItem>(
      `SELECT * FROM items WHERE company_id = ? ORDER BY discovered_at DESC LIMIT ${Number(limit)}`,
      [companyId],
    );
  },

  /** Collected items that have not yet been turned into a signal, with source metadata. */
  async unanalyzed(companyId: string, limit = 60): Promise<(IntelligenceItem & { source_name: string; source_credibility: number })[]> {
    const db = await getDB();
    return db.all(
      `SELECT i.*, COALESCE(s.name, 'Unknown') AS source_name, COALESCE(s.credibility, 3) AS source_credibility
       FROM items i
       LEFT JOIN sources s ON s.id = i.source_id
       WHERE i.company_id = ? AND i.analyzed_at IS NULL
       ORDER BY i.discovered_at DESC LIMIT ${Number(limit)}`,
      [companyId],
    );
  },

  async markAnalyzed(ids: string[]) {
    if (!ids.length) return;
    const db = await getDB();
    const placeholders = ids.map(() => "?").join(",");
    await db.run(`UPDATE items SET analyzed_at = ? WHERE id IN (${placeholders})`, [nowISO(), ...ids]);
  },

  async count(companyId: string): Promise<number> {
    const db = await getDB();
    const row = await db.get<{ c: number }>(`SELECT COUNT(*) c FROM items WHERE company_id = ?`, [companyId]);
    return row?.c ?? 0;
  },
};

/* --------------------------------------------------------------- signals */

export const Signals = {
  async add(sig: Omit<Signal, "id" | "created_at">): Promise<string> {
    const db = await getDB();
    const id = newId("sig");
    await db.run(
      `INSERT INTO signals (id,company_id,item_id,category,headline,what_happened,occurred_at,source_url,source_name,verified,verification_note,business_area,impact_type,relevance,business_impact,urgency,credibility,recency,novelty,score,why_it_matters,recommendation,interpretation,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        id, sig.company_id, sig.item_id, sig.category, sig.headline, sig.what_happened, sig.occurred_at, sig.source_url, sig.source_name,
        sig.verified, sig.verification_note, sig.business_area, sig.impact_type, sig.relevance, sig.business_impact, sig.urgency,
        sig.credibility, sig.recency, sig.novelty, sig.score, sig.why_it_matters, sig.recommendation, sig.interpretation, nowISO(),
      ],
    );
    return id;
  },

  async list(companyId: string, filter?: { category?: string; impact?: string; verified?: string; minScore?: number; limit?: number }): Promise<Signal[]> {
    const db = await getDB();
    const where = ["company_id = ?"];
    const params: any[] = [companyId];
    if (filter?.category) { where.push("category = ?"); params.push(filter.category); }
    if (filter?.impact) { where.push("impact_type = ?"); params.push(filter.impact); }
    if (filter?.verified === "verified") where.push("verified = 1");
    if (filter?.verified === "interpretation") where.push("verified = 0");
    if (filter?.minScore != null) { where.push("score >= ?"); params.push(filter.minScore); }
    const limit = Number(filter?.limit ?? 200);
    return db.all<Signal>(`SELECT * FROM signals WHERE ${where.join(" AND ")} ORDER BY score DESC LIMIT ${limit}`, params);
  },

  /** Signals created since a timestamp — used to fill a weekly report window. */
  async since(companyId: string, isoFrom: string): Promise<Signal[]> {
    const db = await getDB();
    return db.all<Signal>(`SELECT * FROM signals WHERE company_id = ? AND created_at >= ? ORDER BY score DESC`, [companyId, isoFrom]);
  },

  /** Feed view: signals plus the raw evidence snippet that backs each one. */
  async feed(
    companyId: string,
    filter?: { category?: string; impact?: string; verified?: string; minScore?: number; limit?: number },
  ): Promise<(Signal & { evidence: string | null })[]> {
    const db = await getDB();
    const where = ["s.company_id = ?"];
    const params: any[] = [companyId];
    if (filter?.category) { where.push("s.category = ?"); params.push(filter.category); }
    if (filter?.impact) { where.push("s.impact_type = ?"); params.push(filter.impact); }
    if (filter?.verified === "verified") where.push("s.verified = 1");
    if (filter?.verified === "interpretation") where.push("s.verified = 0");
    if (filter?.minScore != null) { where.push("s.score >= ?"); params.push(filter.minScore); }
    const limit = Number(filter?.limit ?? 200);
    return db.all<Signal & { evidence: string | null }>(
      `SELECT s.*, i.evidence AS evidence
       FROM signals s
       LEFT JOIN items i ON i.id = s.item_id
       WHERE ${where.join(" AND ")}
       ORDER BY s.score DESC LIMIT ${limit}`,
      params,
    );
  },

  async itemHasSignal(itemId: string): Promise<boolean> {
    const db = await getDB();
    const row = await db.get(`SELECT id FROM signals WHERE item_id = ? LIMIT 1`, [itemId]);
    return Boolean(row);
  },
};

/* ---------------------------------------------------------------- briefs */

export const Briefs = {
  async create(b: Omit<Brief, "id">): Promise<string> {
    const db = await getDB();
    const id = newId("brief");
    await db.run(
      `INSERT INTO briefs (id,company_id,kind,period_start,period_end,generated_at,trigger,status,report,markdown,error)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id, b.company_id, b.kind, b.period_start, b.period_end, b.generated_at, b.trigger, b.status, b.report, b.markdown, b.error],
    );
    return id;
  },

  async list(companyId: string, kind?: string): Promise<Brief[]> {
    const db = await getDB();
    if (kind) return db.all<Brief>(`SELECT * FROM briefs WHERE company_id = ? AND kind = ? ORDER BY generated_at DESC`, [companyId, kind]);
    return db.all<Brief>(`SELECT * FROM briefs WHERE company_id = ? ORDER BY generated_at DESC`, [companyId]);
  },

  async get(id: string): Promise<Brief | undefined> {
    const db = await getDB();
    return db.get<Brief>(`SELECT * FROM briefs WHERE id = ?`, [id]);
  },
};

/* ----------------------------------------------------------- schedule runs */

export const Runs = {
  async start(job: ScheduleRun["job"], companyId: string | null, plannedFor?: string | null): Promise<string> {
    const db = await getDB();
    const id = newId("run");
    await db.run(
      `INSERT INTO schedule_runs (id,company_id,job,planned_for,started_at,status,detail) VALUES (?,?,?,?,?,?,?)`,
      [id, companyId, job, plannedFor ?? null, nowISO(), "running", null],
    );
    return id;
  },

  async finish(id: string, status: "success" | "failed", detail?: string, error?: string) {
    const db = await getDB();
    await db.run(`UPDATE schedule_runs SET finished_at = ?, status = ?, detail = ?, error = ? WHERE id = ?`, [
      nowISO(), status, detail ?? null, error ?? null, id,
    ]);
  },

  async list(companyId?: string, limit = 50): Promise<ScheduleRun[]> {
    const db = await getDB();
    const n = Number(limit);
    if (companyId) return db.all<ScheduleRun>(`SELECT * FROM schedule_runs WHERE company_id = ? ORDER BY started_at DESC LIMIT ${n}`, [companyId]);
    return db.all<ScheduleRun>(`SELECT * FROM schedule_runs ORDER BY started_at DESC LIMIT ${n}`);
  },

  async lastOf(job: ScheduleRun["job"], companyId: string): Promise<ScheduleRun | undefined> {
    const db = await getDB();
    return db.get<ScheduleRun>(`SELECT * FROM schedule_runs WHERE job = ? AND company_id = ? ORDER BY started_at DESC LIMIT 1`, [job, companyId]);
  },
};

/* --------------------------------------------------------------- actions */

export const Actions = {
  async list(companyId: string): Promise<ActionItem[]> {
    const db = await getDB();
    return db.all<ActionItem>(`SELECT * FROM actions WHERE company_id = ? ORDER BY created_at DESC`, [companyId]);
  },

  async addMany(companyId: string, briefId: string | null, rows: { title: string; reason?: string; owner?: string; priority?: string }[]) {
    const db = await getDB();
    const ts = nowISO();
    for (const r of rows) {
      await db.run(
        `INSERT INTO actions (id,company_id,brief_id,title,reason,owner,priority,status,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [newId("act"), companyId, briefId, r.title, r.reason ?? null, r.owner ?? null, r.priority ?? "medium", "open", ts, ts],
      );
    }
  },

  async update(id: string, patch: Partial<ActionItem>) {
    const db = await getDB();
    const keys = ["status", "owner", "priority", "title", "reason"].filter((k) => k in patch);
    if (!keys.length) return;
    await db.run(`UPDATE actions SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, [
      ...keys.map((k) => (patch as any)[k]), nowISO(), id,
    ]);
  },

  async remove(id: string) {
    const db = await getDB();
    await db.run(`DELETE FROM actions WHERE id = ?`, [id]);
  },
};

/* ------------------------------------------------------------- crawl runs */

export const CrawlRuns = {
  async create(run: { company_id: string; source_id: string | null; status: string; items_found: number; items_new: number; http_status: number | null; error: string | null }) {
    const db = await getDB();
    await db.run(
      `INSERT INTO crawl_runs (id,company_id,source_id,started_at,finished_at,status,items_found,items_new,http_status,error)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [newId("crawl"), run.company_id, run.source_id, nowISO(), nowISO(), run.status, run.items_found, run.items_new, run.http_status, run.error],
    );
  },

  async list(companyId: string, limit = 60) {
    const db = await getDB();
    return db.all(`SELECT * FROM crawl_runs WHERE company_id = ? ORDER BY started_at DESC LIMIT ${Number(limit)}`, [companyId]);
  },
};

/* ---------------------------------------------------------------- uploads */

export const Uploads = {
  async add(u: { company_id: string; filename: string; kind: string; size: number; summary: unknown; findings: unknown }) {
    const db = await getDB();
    const id = newId("upl");
    await db.run(
      `INSERT INTO uploads (id,company_id,filename,kind,size,summary,findings,uploaded_at) VALUES (?,?,?,?,?,?,?,?)`,
      [id, u.company_id, u.filename, u.kind, u.size, JSON.stringify(u.summary ?? null), JSON.stringify(u.findings ?? null), nowISO()],
    );
    return id;
  },

  async list(companyId: string) {
    const db = await getDB();
    const rows = await db.all<any>(`SELECT * FROM uploads WHERE company_id = ? ORDER BY uploaded_at DESC`, [companyId]);
    return rows.map((r) => ({ ...r, summary: json(r.summary, null), findings: json(r.findings, null) }));
  },
};

/* ----------------------------------------------------------- audit results */

export const Audit = {
  async addMany(companyId: string, briefId: string | null, rows: { source_id?: string | null; finding_type: string; detail: string; recommendation?: string }[]) {
    const db = await getDB();
    for (const r of rows) {
      await db.run(
        `INSERT INTO audit_findings (id,company_id,brief_id,source_id,finding_type,detail,recommendation,created_at) VALUES (?,?,?,?,?,?,?,?)`,
        [newId("aud"), companyId, briefId, r.source_id ?? null, r.finding_type, r.detail, r.recommendation ?? null, nowISO()],
      );
    }
  },

  async list(companyId: string, limit = 100) {
    const db = await getDB();
    return db.all(`SELECT * FROM audit_findings WHERE company_id = ? ORDER BY created_at DESC LIMIT ${Number(limit)}`, [companyId]);
  },
};

/* ------------------------------------------------------------- dashboard stats */

export const Stats = {
  async forCompany(companyId: string) {
    const db = await getDB();
    const one = async (q: string, p: any[]) => (await db.get<{ c: number }>(q, p))?.c ?? 0;
    const [sources, approved, items, signals, briefs] = await Promise.all([
      one(`SELECT COUNT(*) c FROM sources WHERE company_id = ?`, [companyId]),
      one(`SELECT COUNT(*) c FROM sources WHERE company_id = ? AND status = 'approved'`, [companyId]),
      one(`SELECT COUNT(*) c FROM items WHERE company_id = ?`, [companyId]),
      one(`SELECT COUNT(*) c FROM signals WHERE company_id = ?`, [companyId]),
      one(`SELECT COUNT(*) c FROM briefs WHERE company_id = ?`, [companyId]),
    ]);
    const byCategory = await db.all<{ category: string; c: number }>(
      `SELECT category, COUNT(*) c FROM sources WHERE company_id = ? GROUP BY category`,
      [companyId],
    );
    return { sources, approved, items, signals, briefs, byCategory };
  },
};
