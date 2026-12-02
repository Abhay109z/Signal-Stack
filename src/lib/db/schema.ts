// One schema, two engines. We deliberately stick to TEXT / INTEGER / REAL and
// TEXT-primary-keys so the exact same DDL runs on SQLite and Postgres.
// Dates and JSON blobs are stored as TEXT (ISO-8601 / JSON strings).

export const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS companies (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    website TEXT NOT NULL,
    industry TEXT,
    summary TEXT,
    settings TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS profiles (
    company_id TEXT PRIMARY KEY,
    one_liner TEXT,
    business_model TEXT,
    products TEXT,
    customer_segments TEXT,
    positioning TEXT,
    verified_facts TEXT,
    assumptions TEXT,
    revenue_streams TEXT,
    competitors TEXT,
    growth_priorities TEXT,
    key_risks TEXT,
    decision_goals TEXT,
    geography TEXT,
    raw_research TEXT,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS interview_questions (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    order_index INTEGER NOT NULL,
    area TEXT NOT NULL,
    question TEXT NOT NULL,
    rationale TEXT,
    answer TEXT,
    skipped INTEGER DEFAULT 0,
    is_followup INTEGER DEFAULT 0,
    parent_id TEXT,
    answered_at TEXT,
    created_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS sources (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    category TEXT NOT NULL,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    type TEXT NOT NULL,
    reason TEXT NOT NULL,
    specificity INTEGER DEFAULT 3,
    credibility INTEGER DEFAULT 3,
    status TEXT NOT NULL DEFAULT 'pending',
    discovery_method TEXT DEFAULT 'ai',
    health TEXT DEFAULT 'unknown',
    last_checked_at TEXT,
    last_http_status INTEGER,
    last_error TEXT,
    last_item_at TEXT,
    consecutive_failures INTEGER DEFAULT 0,
    items_seen INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS competitors (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    name TEXT NOT NULL,
    website TEXT,
    kind TEXT,
    positioning TEXT,
    why_relevant TEXT,
    watch_for TEXT,
    created_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS crawl_runs (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    source_id TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    status TEXT NOT NULL,
    items_found INTEGER DEFAULT 0,
    items_new INTEGER DEFAULT 0,
    http_status INTEGER,
    error TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    source_id TEXT,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    url TEXT,
    author TEXT,
    published_at TEXT,
    discovered_at TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    evidence TEXT,
    raw_text TEXT,
    duplicate_of TEXT,
    analyzed_at TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS signals (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    item_id TEXT,
    category TEXT NOT NULL,
    headline TEXT NOT NULL,
    what_happened TEXT NOT NULL,
    occurred_at TEXT,
    source_url TEXT,
    source_name TEXT,
    verified INTEGER DEFAULT 1,
    verification_note TEXT,
    business_area TEXT,
    impact_type TEXT,
    relevance INTEGER DEFAULT 3,
    business_impact INTEGER DEFAULT 3,
    urgency INTEGER DEFAULT 3,
    credibility INTEGER DEFAULT 3,
    recency INTEGER DEFAULT 3,
    novelty INTEGER DEFAULT 3,
    score REAL DEFAULT 0,
    why_it_matters TEXT,
    recommendation TEXT,
    interpretation TEXT,
    created_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS briefs (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    period_start TEXT,
    period_end TEXT,
    generated_at TEXT NOT NULL,
    trigger TEXT DEFAULT 'manual',
    status TEXT DEFAULT 'ready',
    report TEXT NOT NULL,
    markdown TEXT,
    error TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS schedule_runs (
    id TEXT PRIMARY KEY,
    company_id TEXT,
    job TEXT NOT NULL,
    planned_for TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    status TEXT NOT NULL,
    detail TEXT,
    error TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS actions (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    brief_id TEXT,
    title TEXT NOT NULL,
    reason TEXT,
    owner TEXT,
    priority TEXT DEFAULT 'medium',
    status TEXT DEFAULT 'open',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS uploads (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    filename TEXT NOT NULL,
    kind TEXT NOT NULL,
    size INTEGER,
    summary TEXT,
    findings TEXT,
    uploaded_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS audit_findings (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    brief_id TEXT,
    source_id TEXT,
    finding_type TEXT NOT NULL,
    detail TEXT,
    recommendation TEXT,
    created_at TEXT NOT NULL
  )`,
];

export const INDEXES: string[] = [
  `CREATE INDEX IF NOT EXISTS idx_sources_company ON sources(company_id, category, status)`,
  `CREATE INDEX IF NOT EXISTS idx_items_company ON items(company_id, discovered_at)`,
  `CREATE INDEX IF NOT EXISTS idx_items_hash ON items(content_hash)`,
  `CREATE INDEX IF NOT EXISTS idx_signals_company ON signals(company_id, category, score)`,
  `CREATE INDEX IF NOT EXISTS idx_briefs_company ON briefs(company_id, generated_at)`,
  `CREATE INDEX IF NOT EXISTS idx_runs_company ON schedule_runs(company_id, started_at)`,
  `CREATE INDEX IF NOT EXISTS idx_questions_company ON interview_questions(company_id, order_index)`,
];
