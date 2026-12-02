import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Companies, Stats } from "@/lib/db/repos";
import { NewCompanyForm } from "@/components/new-company-form";
import { Stat } from "@/components/ui";
import { timeAgo } from "@/lib/client";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const companies = await Companies.list();
  const withStats = await Promise.all(companies.map(async (c) => ({ company: c, stats: await Stats.forCompany(c.id) })));

  const totals = withStats.reduce(
    (acc, { stats }) => ({
      sources: acc.sources + stats.approved,
      signals: acc.signals + stats.signals,
      items: acc.items + stats.items,
      briefs: acc.briefs + stats.briefs,
    }),
    { sources: 0, signals: 0, items: 0, briefs: 0 },
  );

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-8 border-b border-line pb-7">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand">Company intelligence</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink sm:text-[34px]">Signal Stack</h1>
        <p className="mt-2.5 max-w-2xl text-[15px] leading-relaxed text-muted">
          Enter a company, let the system research it and run a short founder interview, then monitor the sources that
          actually matter and read the Monday Morning Brief.
        </p>
      </header>

      <NewCompanyForm />

      {companies.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-[15px] font-semibold text-ink">Configured companies</h2>

          {totals.sources > 0 && (
            <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Approved sources" value={totals.sources} />
              <Stat label="Items collected" value={totals.items} />
              <Stat label="Signals analysed" value={totals.signals} />
              <Stat label="Briefs written" value={totals.briefs} />
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {withStats.map(({ company, stats }) => (
              <Link
                key={company.id}
                href={`/company/${company.id}`}
                className="card group p-5 transition duration-200 hover:-translate-y-0.5 hover:border-brand hover:shadow-lift"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-[15px] font-semibold text-ink">{company.name}</h3>
                    <p className="mt-0.5 truncate text-xs text-faint">
                      {company.industry || "Industry unknown"} · added {timeAgo(company.created_at)}
                    </p>
                  </div>
                  <ArrowRight size={16} className="mt-0.5 shrink-0 text-faint transition group-hover:text-brand" />
                </div>
                {company.summary && <p className="mt-3 line-clamp-2 text-sm text-muted">{company.summary}</p>}
                <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-faint">
                  <span>{stats.approved} sources</span>
                  <span>{stats.items} items</span>
                  <span>{stats.signals} signals</span>
                  <span>{stats.briefs} briefs</span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {!companies.length && (
        <p className="mt-8 text-sm text-faint">
          Nothing configured yet. Start with <span className="text-muted">MeetUniversity</span> — it is the primary
          demonstration company.
        </p>
      )}
    </div>
  );
}
