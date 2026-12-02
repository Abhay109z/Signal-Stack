# Cost Statement

Signal Stack is built entirely on free / open-source software and genuinely free
service tiers. There are no paid APIs, no paid scraping services and no paid AI.
This page lists what is used, what the free limits are, and how the system stays
inside them.

## Software (free, open source)

| Component | Licence | Notes |
| --- | --- | --- |
| Next.js 15 / React 19 | MIT | App framework and dashboard |
| TypeScript | Apache-2.0 | Types |
| Tailwind CSS | MIT | Styling |
| better-sqlite3 | MIT | SQLite driver under Node |
| `bun:sqlite` | MIT | SQLite driver under Bun (built in) |
| postgres.js | Unlicense | Postgres driver (Supabase) |
| cheerio | MIT | HTML extraction |
| fast-xml-parser | MIT | RSS/Atom parsing |
| pdf-parse | MIT | PDF text extraction |
| xlsx (SheetJS) | Apache-2.0 | Excel/CSV extraction |
| lucide-react | ISC | Icons |

## AI

| Service | Tier | Used for |
| --- | --- | --- |
| Google Gemini API | Free tier (`gemini-2.0-flash`) | Research, interview, discovery, analysis, brief |

The client is provider-agnostic: OpenRouter's `:free` models, or an OpenAI /
Anthropic key, can be dropped in by changing `LLM_PROVIDER` — still no paid
requirement. Everything degrades to a clear message if no key is present; nothing
is silently faked.

**Free-tier limits we design around.** Gemini's free tier is rate-limited
(requests per minute and per day) and is not meant for bulk throughput. We handle
this with a single global throttle (`LLM_MIN_GAP_MS`, default 1.5 s between
calls) and exponential-backoff retries on 429/5xx. Content is batched — analysis
covers five items per call, and one brief call writes the whole report — to keep
the number of requests low. In practice a full company pass (research, ten
questions, discovery, analysis of ~30–50 items, one brief) is a few dozen calls,
comfortably inside the daily free allowance.

## Hosting / infrastructure

| Service | Tier | Notes |
| --- | --- | --- |
| SQLite (local file) | Free | Zero-setup default for development and the demo |
| Supabase Postgres | Free tier | Used for the deployed URL |
| Vercel | Hobby (free) | Hosting + Cron for the weekly/monthly jobs |

## Crawling

Only public sources are fetched, and only within the rules:

- `robots.txt` is respected, including `Crawl-delay`; disallowed paths are
  refused.
- A minimum per-host delay (default 1200 ms) and a hard timeout keep load low.
- No credentials are ever sent, and no authentication or technical protection is
  bypassed.
- Re-runs are idempotent (content-hash de-dup), so nothing is crawled twice for
  no reason.

## Honest limitations

- **Free AI tiers can be rate-limited**, especially on a busy day. The system
  retries with backoff and surfaces failures rather than hiding them, but a large
  backfill on a saturated free key will be slow.
- **Some sites block crawlers or have no feed.** Those candidates fail
  verification and are parked for manual review; they are never claimed as
  working sources.
- **Vercel's Hobby cron does not run to the second** and has a limited number of
  jobs. The weekly and monthly cadence fits comfortably; the local worker is the
  fallback when minute-level control is needed.
- **Supabase's free Postgres** pauses inactive projects and has storage/row
  limits, which is fine for this workload.

Total recurring cost of the demonstrated setup: **$0**, within free tiers.
