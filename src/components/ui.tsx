import * as React from "react";
import { CATEGORY_LABEL, type ImpactType, type SourceCategory } from "@/lib/types";

/* Pure, hook-free presentational pieces shared by server and client trees. */

export function Card({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return <div className={`card p-5 ${className}`}>{children}</div>;
}

export function SectionHeading({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        <h2 className="text-[15px] font-semibold tracking-tight text-ink">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-faint">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function Chip({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "ok" | "warn" | "danger" | "brand" }) {
  const tones: Record<string, string> = {
    neutral: "text-muted",
    ok: "border-ok/40 text-ok",
    warn: "border-warn/40 text-warn",
    danger: "border-danger/40 text-danger",
    brand: "border-brand/40 text-brand",
  };
  return <span className={`chip ${tones[tone]}`}>{children}</span>;
}

const CATEGORY_TONE: Record<SourceCategory, string> = {
  customers: "border-accent/40 text-accent",
  competitors: "border-brand/40 text-brand",
  market: "border-warn/40 text-warn",
  internal: "border-ok/40 text-ok",
};

export function CategoryPill({ category }: { category: SourceCategory }) {
  return <span className={`chip ${CATEGORY_TONE[category]}`}>{CATEGORY_LABEL[category]}</span>;
}

export function ImpactTag({ impact }: { impact: ImpactType }) {
  const map: Record<ImpactType, { tone: string; label: string }> = {
    opportunity: { tone: "border-ok/40 text-ok", label: "Opportunity" },
    threat: { tone: "border-danger/40 text-danger", label: "Threat" },
    neutral: { tone: "text-muted", label: "Neutral" },
  };
  return <span className={`chip ${map[impact].tone}`}>{map[impact].label}</span>;
}

export function Score({ score }: { score: number }) {
  const tone = score >= 78 ? "text-danger" : score >= 62 ? "text-warn" : score >= 45 ? "text-brand" : "text-faint";
  return (
    <span className={`inline-flex items-baseline gap-1 font-semibold tabular-nums ${tone}`}>
      <span className="text-lg">{Math.round(score)}</span>
      <span className="text-[10px] text-faint">/100</span>
    </span>
  );
}

/** The six ranking dimensions, shown so the reader can see *why* a signal ranked. */
export function ScoreBreakdown({
  dims,
}: {
  dims: { label: string; value: number }[];
}) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
      {dims.map((d) => (
        <div key={d.label}>
          <div className="mb-1 flex justify-between text-[11px] text-faint">
            <span>{d.label}</span>
            <span className="tabular-nums">{d.value}/5</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-elevated">
            <div className="h-full rounded-full bg-brand" style={{ width: `${(d.value / 5) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="card px-4 py-3.5">
      <div className="text-[11px] font-medium uppercase tracking-wide text-faint">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-ink">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-faint">{hint}</div>}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-faint">{children}</div>
  );
}

export function Spinner({ size = 14 }: { size?: number }) {
  return (
    <span
      className="inline-block animate-spin rounded-full border-2 border-current border-t-transparent align-[-2px]"
      style={{ width: size, height: size }}
    />
  );
}

export function Bullets({ items }: { items: string[] }) {
  if (!items.length) return <span className="text-sm text-faint">—</span>;
  return (
    <ul className="space-y-1.5">
      {items.map((t, i) => (
        <li key={i} className="flex gap-2 text-sm leading-relaxed text-muted">
          <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-faint" />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  );
}
