# Signal Stack — Technical Documentation

A company intelligence and executive briefing engine. This document covers the
architecture, source discovery, crawling, ranking, AI analysis, scheduling and
the reliability decisions behind them. It is intentionally short and factual.

---

## 1. Architecture

```
┌────────────┐   ┌──────────────────────────────────────────────┐
│  Dashboard │──▶│  Next.js route handlers  (src/app/api/**)     │
│  (React)   │   └───────────────┬──────────────────────────────┘
└────────────┘                   │
                    ┌────────────▼─────────────┐
                    │  Pipeline (src/lib/pipeline)│  orchestrates each step
                    └───┬─────────┬─────────┬────┘
        ┌───────────────┘         │         └───────────────┐
        ▼                         ▼                         ▼
┌───────────────┐        ┌────────────────┐        ┌────────────────┐
│  AI layer     │        │  Crawl layer   │        │  Data layer    │
│  (src/lib/ai) │        │ (src/lib/crawl)│        │  (src/lib/db)  │
│  provider,    │        │ robots, http,  │        │ schema + one   │
│  research,    │        │ extract,       │        │ facade over    │
│  interview,   │        │ monitor        │        │ SQLite/Postgres│
│  discovery,   │        └────────────────┘        └────────────────┘
│  analyze,     │
│  brief        │
└───────────────┘
```

Four rules shape the codebase:

1. **The model proposes, the system verifies.** Anything the LLM asserts about
   the outside world (a source URL, a competitor) is checked against reality
   before it is stored.
2. **Evidence is kept apart from interpretation.** Every signal records whether
   the source's own text supports the claim, or whether it is our reading.
3. **One schema, two engines.** The same SQL DDL runs on SQLite and Postgres;
   the only dialect gap is handled in one place.
4. **Nothing is hard-coded per company.** Questions, competitors and sources are
   all generated from the company's own research and profile.

### Stack

- Next.js 15 App Router, React 19, TypeScript, Tailwind CSS 3.4.
- Theme is driven entirely by CSS variables (`hsl(var(--…))`) with
  `darkMode: "class"`, so light and dark share one set of semantic class names.
- No ORM. The query surface is small and raw SQL keeps both dialects honest.

### Data layer

[schema.ts](file:///Users/mymackbook/Documents/trae_projects/Signal-Stack/src/lib/db/schema.ts)
defines thirteen tables (`companies`, `profiles`, `interview_questions`,
`sources`, `competitors`, `crawl_runs`, `items`, `signals`, `briefs`,
`schedule_runs`, `actions`, `uploads`, `audit_findings`). Types are limited to
`TEXT`/`INTEGER`/`REAL` with `TEXT` primary keys; dates and JSON are stored as
ISO/JSON text. That single constraint is what lets the identical DDL run on both
engines.

[index.ts](file:///Users/mymackbook/Documents/trae_projects/Signal-Stack/src/lib/db/index.ts)
exposes a four-method facade (`all`/`get`/`run`/`exec`). For Postgres it rewrites
`?` placeholders to `$1, $2, …`. For SQLite it selects the driver at runtime:
`better-sqlite3` under Node, Bun's built-in `bun:sqlite` under Bun (the native
addon cannot load in Bun). The schema is applied idempotently on first
connection, so there is no migration step.

---

## 2. Source discovery

[discovery.ts](file:///Users/mymackbook/Documents/trae_projects/Signal-Stack/src/lib/ai/discovery.ts)
runs two model calls — competitors, then sources — and then does the part that
matters:

1. Competitor websites are merged into the candidate source list even if the
   model forgot them.
2. Candidates are normalised, de-duplicated by URL, and capped at 34.
3. **Every candidate URL is probed live** (`probeUrl` → robots check + fetch),
   five at a time.
4. A candidate is accepted only if it responds below HTTP 400. Unreachable ones
   are returned as `rejected` and parked as `pending` sources with the reason, so
   you can approve them manually if you can verify them yourself.

This is why the stack contains only URLs that actually resolved at discovery
time. The model's word is never the evidence; the fetch is.

The prompt asks for 6–9 sources per category, prefers RSS/Atom and stable public
pages, and requires a one-sentence reason tied to *this* company's problem space.
Free-text reasons are not trusted blindly either — specificity and credibility
are clamped to 1–5 in code.

### Re-assessment after a context change

`reassessSources` takes the existing sources plus a free-text change report and
returns `keep` / `drop` / `add` with a rationale. Drops are paused (kept for
history, not deleted) and new candidates are added as `pending`. This is the
stress-test path: change the business and the stack should change with it.

---

## 3. Crawling

[monitor.ts](file:///Users/mymackbook/Documents/trae_projects/Signal-Stack/src/lib/crawl/monitor.ts)
is the per-source collector; the support modules sit beside it.

- **robots.txt** ([robots.ts](file:///Users/mymackbook/Documents/trae_projects/Signal-Stack/src/lib/crawl/robots.ts)):
  a small parser that groups rules by `User-agent`, matches our token then `*`,
  honours `Disallow`/`Allow` (longest match wins, ties allow) and reads
  `Crawl-delay`. Results are cached for six hours. A disallowed path fails the
  crawl with the reason recorded — Google News's `/rss/search` is refused this
  way, which is the behaviour we want.
- **Polite fetch** ([http.ts](file:///Users/mymackbook/Documents/trae_projects/Signal-Stack/src/lib/crawl/http.ts)):
  one rate-limiter per host (`CRAWL_MIN_DELAY_MS`, default 1200 ms), a hard
  timeout, a descriptive user-agent, and no credentials ever. It never follows an
  authenticated path.
- **Extraction** ([extract.ts](file:///Users/mymackbook/Documents/trae_projects/Signal-Stack/src/lib/crawl/extract.ts)):
  detects RSS 2.0 / Atom / RDF and parses entries (title, absolute link,
  normalised date, summary); otherwise pulls readable article text, a dated
  snippet and outbound/feed links with cheerio.
- **Storage & de-duplication:** each item gets a `sha256` content hash; the same
  URL or hash is skipped, so re-running a crawl is idempotent. Every item keeps
  its `evidence` snippet, raw text and source URL.
- **Health tracking:** each run updates `health`, `last_http_status`,
  `consecutive_failures` and `last_item_at` on the source, and writes a
  `crawl_runs` row. Failures become visible instead of disappearing.

---

## 4. Ranking

[ranking.ts](file:///Users/mymackbook/Documents/trae_projects/Signal-Stack/src/lib/ranking.ts)
scores each signal from six dimensions on a 1–5 scale:

| Dimension | Weight |
| --- | --- |
| Relevance to the company | 0.25 |
| Business impact | 0.25 |
| Urgency | 0.15 |
| Source credibility | 0.15 |
| Recency | 0.10 |
| Novelty | 0.10 |

The composite is `round(Σ (value/5 · weight) · 1000)/10`, i.e. 0–100 with one
decimal. Crucially, the **individual dimensions are stored on the signal row**,
so the UI and the brief can show why something ranked where it did rather than
presenting a single opaque number.

There is a deliberate split between three things that are easy to conflate:

- **Source credibility** — is the outlet reliable?
- **Evidence strength** — does the item's own text actually support the claim?
  (recorded as `verified` + `verification_note`)
- **Strategic relevance** — does it matter to *this* business?

An AI score is never treated as proof that an event is true. `verified` is only
set when the source's own text backs the claim; otherwise the item is labelled an
interpretation.

---

## 5. AI analysis

[analyze.ts](file:///Users/mymackbook/Documents/trae_projects/Signal-Stack/src/lib/ai/analyze.ts)
processes unanalysed items in batches of five. For each item the model must
answer the questions the brief asks of every development:

- what happened, and when;
- is it verified, and what would confirm or refute it;
- why it matters **to this company**;
- which business area it hits;
- opportunity / threat / neutral;
- how urgent;
- what to consider doing;
- and, separately flagged, its own strategic interpretation.

The model returns the raw scores; the **composite score is computed in code** so
ranking stays consistent and auditable regardless of provider. Items the model
judges irrelevant are marked analysed (`analyzed_at`) and produce no signal, so
noise is never re-analysed on the next pass.

[provider.ts](file:///Users/mymackbook/Documents/trae_projects/Signal-Stack/src/lib/ai/provider.ts)
is the single choke point for all model calls: a global queue with a minimum gap
between calls (free tiers are stingy), exponential-backoff retries on
429/5xx/network errors, and defensive JSON extraction that tolerates
code-fenced or chatty output. Switching provider is an env change, not a
refactor.

---

## 6. The Monday Morning Brief

[brief.ts](file:///Users/mymackbook/Documents/trae_projects/Signal-Stack/src/lib/ai/brief.ts)
sends the period's signals (up to ten per category, ranked) to the model and asks
for the exact report shape: executive summary (five items), the four
intelligence sections, opportunities, risks, ranked actions with owners, and a
watchlist. Categories with no signals are recorded in `empty_categories` and the
rendered markdown says so plainly — no filler is manufactured.

The **source appendix is assembled in code** from our own stored items, not from
the model, so every cited link, date and evidence snippet is real and traceable.
Priorities and urgencies are normalised to `high|medium|low`. The markdown is
stored with the brief and downloadable.

Internal uploads (CSV/XLSX/PDF/TXT) are analysed separately
([internal.ts](file:///Users/mymackbook/Documents/trae_projects/Signal-Stack/src/lib/ai/internal.ts));
each finding also becomes an internal signal so it flows into the feed and the
brief.

---

## 7. Scheduling & reliability

[schedule.ts](file:///Users/mymackbook/Documents/trae_projects/Signal-Stack/src/lib/schedule.ts)
defines two jobs and wraps each in `tracked()`:

- **Weekly brief** — crawl approved sources → analyse new material → write brief.
- **Monthly audit** — probe every approved source for dead links, flag inactive
  and duplicate sources, discover newly available candidates, and write a
  health report.

`tracked()` writes a `schedule_runs` row *before* the work starts and updates it
on completion, recording the error when a job fails. Those rows are surfaced in
the dashboard, so a failed run is visible rather than silent.

Three ways to run them:

- **Local worker** (`bun run worker` with `ENABLE_SCHEDULER=true`) polls each
  company's cadence and fires whatever is due. It is deliberately dumb —
  check → run → sleep — so a restart can't double-fire, and a missed window
  self-heals on the next tick.
- **Cron routes** `/api/cron/weekly` and `/api/cron/monthly`, guarded by
  `CRON_SECRET`.
- **Manual trigger** from the dashboard at any time.

Reliability choices worth naming:

- Fetches are idempotent (content-hash de-dup) so re-running is safe.
- A failed company crawl does not lose the company record; the error is
  surfaced instead.
- Discovery never stores an unverified URL as approved.
- Analysis marks processed items so nothing loops forever.
- Free-tier limits are respected by a global LLM throttle and per-host crawl
  delays; failures degrade to a visible status rather than a crash.

---

## 8. Dashboard

Company Setup · Company Intelligence Profile (editable, verified facts vs
assumptions) · AI Interview · Signal Stack (with the full Source Manager) ·
Intelligence Feed (filter by category, impact, verification, source, date,
minimum score, and free text) · Monday Brief (history, evidence links, action
tracking, markdown export) · Settings (briefing time, timezone, monitoring and
refresh cadence, audit day, run history).

The interface ships with a combined dark/light theme; the choice persists and
applies without a flash on load.
