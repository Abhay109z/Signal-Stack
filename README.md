# Signal Stack

Company intelligence and executive briefing engine. You enter a company and its
website, the system researches it, runs an adaptive 10-question founder
interview, builds a justified monitoring stack across four categories
(Customers, Competitors, Market, Internal), crawls the approved sources, ranks
what it finds, and writes a Monday Morning Brief a founder would actually read.

Built for the EDXSO AI Engineer Intern assignment. The demo company is
[MeetUniversity](https://www.meetuniversity.com), with two extra companies used
to prove the system isn't tuned to one business.

---

## What's inside

- **Adaptive interview** — questions are generated from the company's own
  research and profile, so no two companies get the same ten. Answers are stored
  on a structured profile you can edit later; follow-ups are generated when an
  answer is substantive; confidential questions can be skipped.
- **Signal Stack** — four categories, every source carrying a specific reason,
  a specificity and a credibility rating. Nothing is hard-coded per company.
- **Verified source discovery** — the model *proposes* sources; the crawler then
  *proves* them by fetching each URL. Unreachable or robots-blocked candidates
  are dropped (or parked as `pending` for you to review), never silently trusted.
- **Polite crawler** — honours `robots.txt` (including `Crawl-delay`), throttles
  per host, times out, and de-duplicates by content hash so re-running is safe.
- **Ranking that explains itself** — six dimensions (relevance, business impact,
  urgency, source credibility, recency, novelty) kept separate and combined into
  a 0–100 score, so the UI can say *why* something ranked highly.
- **Evidence vs interpretation** — every development is tagged verified or
  interpretation, with a note on what would confirm or refute it.
- **Monday Morning Brief** — executive summary, four intelligence sections,
  opportunities, risks, ranked actions with owners, a watchlist and a source
  appendix built from stored evidence. Empty categories say so instead of being
  padded.
- **Automation** — a weekly brief job and a monthly Signal Stack audit (dead
  URLs, duplicates, inactive sources, newly discovered candidates), both
  triggerable manually and both logged so failures are visible.

## Tech

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind 3.4 (CSS-variable
dark/light theme) · raw SQL over SQLite **or** Postgres · a provider-agnostic LLM
client (Gemini by default, with OpenRouter / OpenAI / Anthropic fallbacks).

Everything runs on free tiers — see [docs/COST.md](docs/COST.md).

---

## Quick start

```bash
bun install

cp .env.example .env.local      # then put a GEMINI_API_KEY in it

bun run seed                    # creates MeetUniversity + Zerodha + Freshworks
bun run dev                     # http://localhost:3000
```

Open the app, pick a company, and work left to right: **Interview → Signal Stack
→ Feed → Monday Brief**.

The SQLite driver is picked automatically: `better-sqlite3` under Node, Bun's
built-in `bun:sqlite` under Bun. No configuration needed either way.

### Running the whole pipeline from the terminal

```bash
bun run demo                    # defaults to MeetUniversity
bun run demo "Groww"
```

This builds the Signal Stack if it's empty, crawls the approved sources,
analyses the new material, and writes the brief. It prints how many sources,
competitors, items and signals it ended up with, plus whether the demonstration
targets were met. It does **not** invent interview answers — complete the
interview in the UI first so the profile is real.

### Scheduler

Two independent jobs: the weekly brief and the monthly source-health audit.

- **Locally:** `ENABLE_SCHEDULER=true bun run worker` starts a poll loop that
  fires whatever each company is due for. Restart-safe; a missed window
  self-heals on the next tick.
- **Hosted:** point Vercel Cron (or GitHub Actions) at
  `/api/cron/weekly` and `/api/cron/monthly`. With `CRON_SECRET` set the routes
  require it (`Authorization: Bearer …` or `?secret=…`).

You can also trigger either job by hand from the dashboard, and every run (and
every failure) shows up under Settings → Automation.

### Tests

```bash
bun run smoke
```

43 offline assertions covering the ranking maths, URL handling, feed/article
parsing and the full DB round-trip (company → sources → items → signals →
runs). No network, no API key, runs against an in-memory database.

---

## Environment

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | The one you need. Free tier. |
| `LLM_PROVIDER` | `gemini` (default) / `openrouter` / `openai` / `anthropic` |
| `DB_DRIVER` | `sqlite` (default) or `postgres` |
| `DATABASE_URL` | Postgres connection string (Supabase / Neon / Render) |
| `ENABLE_SCHEDULER` | `true` to run the local worker's poll loop |
| `CRON_SECRET` | Guards the `/api/cron/*` routes |
| `CRAWL_MIN_DELAY_MS` | Per-host courtesy gap (default 1200 ms) |

See [.env.example](.env.example) for the full list.

## Deploying (live URL)

Every host needs Postgres — an ephemeral/serverless disk can't hold the SQLite
file — and the app picks it up automatically from `DATABASE_URL`.

### Render

The repo ships a [`render.yaml`](render.yaml) blueprint, so it's one step:

1. Push this repo to GitHub.
2. In Render: **New → Blueprint**, pick the repo. Render creates a free web
   service **and** a free Postgres instance from `render.yaml`.
3. Paste your `GEMINI_API_KEY` when prompted. Everything else is wired — the
   connection string, `DB_DRIVER=postgres`, and a generated `CRON_SECRET`.
4. The schema builds itself on the first request; `/api/status` is the health
   check Render polls.

Notes for the free plan: web services sleep when idle (the first hit after a
nap is slow), and Render's free Postgres has a limited lifetime — for a durable
free database, set `DATABASE_URL` to a Neon or Supabase string instead. Render
cron is a paid feature, so on free, schedule the two jobs from an external cron
(e.g. cron-job.org) hitting `/api/cron/weekly` and `/api/cron/monthly` with
`Authorization: Bearer <CRON_SECRET>`.

### Vercel

1. Create a Supabase project and copy its Postgres connection string.
2. On Vercel, set `DB_DRIVER=postgres`, `DATABASE_URL=…`, `GEMINI_API_KEY=…`
   and `CRON_SECRET=…`.
3. Add the two cron entries from `vercel.json` (weekly + monthly).

The schema is created on first request — there's no separate migration step. The
same DDL runs on both engines; the only dialect difference is the `?` → `$n`
placeholder rewrite in [src/lib/db/index.ts](file:///Users/mymackbook/Documents/trae_projects/Signal-Stack/src/lib/db/index.ts).

---

## How it works, briefly

1. **Research** — fetch the company's own site, ask the model to separate
   verified facts from assumptions, store the profile.
2. **Interview** — generate ten company-specific questions; collect answers and
   follow-ups.
3. **Discovery** — propose competitors and sources, then probe every URL live.
4. **Monitor** — crawl approved sources, store new items with evidence and links.
5. **Analyse** — turn items into ranked signals answering what/when/source/
   verified/why/area/impact/urgency/action.
6. **Brief** — compose the Monday report; assemble the appendix from our own
   stored evidence.

The deeper write-up is in [docs/TECHNICAL.md](docs/TECHNICAL.md).

## Converting a new company

Nothing about a company is hard-coded. Add any company in the UI (or via the
API), and discovery, sources, competitors, questions and the brief are all
generated for it. To prove the stack re-assesses itself, change the business
context of a configured company from the Signal Stack page — the engine will
tell you which sources no longer earn their place and what to add.

## Project layout

```
src/lib/ai/       research, interview, discovery, analysis, brief, provider
src/lib/crawl/    robots, polite fetcher, HTML/feed extraction, monitor
src/lib/db/       schema + driver facade + repositories
src/lib/          ranking, pipeline, schedule, config, types
src/app/          dashboard pages and API routes
src/components/   UI building blocks
scripts/          seed, demo, smoke
```
