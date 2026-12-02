// Shared domain types. These mirror the database tables one-for-one so the
// repository layer and the UI speak the same language.

export type SourceCategory = "customers" | "competitors" | "market" | "internal";

export const CATEGORIES: SourceCategory[] = ["customers", "competitors", "market", "internal"];

export const CATEGORY_LABEL: Record<SourceCategory, string> = {
  customers: "Customers",
  competitors: "Competitors",
  market: "Market",
  internal: "Internal",
};

export type SourceType =
  | "rss"
  | "news"
  | "html"
  | "forum"
  | "review"
  | "social"
  | "regulatory"
  | "upload";

export type SourceStatus = "pending" | "approved" | "rejected" | "dead" | "paused";

export type ImpactType = "opportunity" | "threat" | "neutral";

export interface Company {
  id: string;
  name: string;
  website: string;
  industry: string | null;
  summary: string | null;
  settings: string | null;
  created_at: string;
  updated_at: string;
}

/** Structured profile built from research + the founder interview. */
export interface CompanyProfile {
  company_id: string;
  one_liner: string | null;
  business_model: string | null;
  products: string[];
  customer_segments: string[];
  positioning: string | null;
  verified_facts: string[];
  assumptions: string[];
  revenue_streams: string[];
  competitors: string[];
  growth_priorities: string[];
  key_risks: string[];
  decision_goals: string[];
  geography: string | null;
  raw_research: string | null;
  updated_at: string;
}

export interface Source {
  id: string;
  company_id: string;
  category: SourceCategory;
  name: string;
  url: string;
  type: SourceType;
  reason: string;
  specificity: number; // 1-5: how tightly scoped to the company's problem space
  credibility: number; // 1-5: source reliability
  status: SourceStatus;
  discovery_method: "ai" | "manual";
  health: "unknown" | "healthy" | "flaky" | "dead";
  last_checked_at: string | null;
  last_http_status: number | null;
  last_error: string | null;
  last_item_at: string | null;
  consecutive_failures: number;
  items_seen: number;
  created_at: string;
  updated_at: string;
}

export interface Competitor {
  id: string;
  company_id: string;
  name: string;
  website: string | null;
  kind: string | null; // direct | indirect | substitute
  positioning: string | null;
  why_relevant: string | null;
  watch_for: string | null;
  created_at: string;
}

export interface InterviewQuestion {
  id: string;
  company_id: string;
  order_index: number;
  area: string;
  question: string;
  rationale: string | null;
  answer: string | null;
  skipped: number;
  is_followup: number;
  parent_id: string | null;
  answered_at: string | null;
  created_at: string;
}

export interface IntelligenceItem {
  id: string;
  company_id: string;
  source_id: string | null;
  category: SourceCategory;
  title: string;
  url: string | null;
  author: string | null;
  published_at: string | null;
  discovered_at: string;
  content_hash: string;
  evidence: string; // the snippet we actually pulled
  raw_text: string | null;
  duplicate_of: string | null;
}

export interface Signal {
  id: string;
  company_id: string;
  item_id: string | null;
  category: SourceCategory;
  headline: string;
  what_happened: string;
  occurred_at: string | null;
  source_url: string | null;
  source_name: string | null;
  verified: number; // 1 verified by source, 0 interpretation
  verification_note: string | null;
  business_area: string;
  impact_type: ImpactType;
  relevance: number;
  business_impact: number;
  urgency: number;
  credibility: number;
  recency: number;
  novelty: number;
  score: number;
  why_it_matters: string;
  recommendation: string | null;
  interpretation: string | null;
  created_at: string;
}

export interface Brief {
  id: string;
  company_id: string;
  kind: "weekly" | "monthly_audit";
  period_start: string | null;
  period_end: string | null;
  generated_at: string;
  trigger: "manual" | "scheduled";
  status: "ready" | "failed";
  report: string; // JSON string of BriefReport
  markdown: string | null;
  error: string | null;
}

export interface ScheduleRun {
  id: string;
  company_id: string | null;
  job: "weekly_brief" | "monthly_audit";
  planned_for: string | null;
  started_at: string;
  finished_at: string | null;
  status: "running" | "success" | "failed";
  detail: string | null;
  error: string | null;
}

export interface CompanySettings {
  briefing_time: string; // "07:00"
  timezone: string;
  weekly_frequency_days: number;
  source_refresh_days: number;
  monthly_audit_day: number;
  crawl_depth: number;
}

export const DEFAULT_SETTINGS: CompanySettings = {
  briefing_time: "07:00",
  timezone: "Asia/Calcutta",
  weekly_frequency_days: 7,
  source_refresh_days: 3,
  monthly_audit_day: 1,
  crawl_depth: 1,
};

export interface ActionItem {
  id: string;
  company_id: string;
  brief_id: string | null;
  title: string;
  reason: string | null;
  owner: string | null;
  priority: "high" | "medium" | "low";
  status: "open" | "in_progress" | "done";
  created_at: string;
  updated_at: string;
}

/* ----- Brief report shape (produced by the brief generator) ----- */

export interface BriefSignalRef {
  headline: string;
  category: SourceCategory;
  source_name: string;
  source_url: string;
  published_at: string | null;
  verified: boolean;
  evidence: string;
  why_it_matters: string;
}

export interface BriefOpportunity {
  title: string;
  evidence: string;
  impact: string;
  next_step: string;
  priority: "high" | "medium" | "low";
}

export interface BriefRisk {
  title: string;
  impact: string;
  urgency: "high" | "medium" | "low";
  evidence: string;
}

export interface BriefAction {
  title: string;
  reason: string;
  owner: string;
  priority: "high" | "medium" | "low";
}

export interface BriefReport {
  company: string;
  period: { start: string; end: string; generated: string };
  executive_summary: { headline: string; detail: string; source_url?: string }[];
  customer_signals: string[];
  competitor_intelligence: string[];
  market_intelligence: string[];
  internal_intelligence: string[];
  opportunities: BriefOpportunity[];
  risks: BriefRisk[];
  recommended_actions: BriefAction[];
  watchlist: string[];
  source_appendix: BriefSignalRef[];
  empty_categories: SourceCategory[];
  limitations: string[];
}

/* ----- AI discovery payloads ----- */

export interface CandidateSource {
  name: string;
  url: string;
  type: SourceType;
  category: SourceCategory;
  reason: string;
  specificity: number;
  credibility: number;
}

export interface CandidateCompetitor {
  name: string;
  website: string | null;
  kind: "direct" | "indirect" | "substitute";
  positioning: string;
  why_relevant: string;
  watch_for: string;
}
