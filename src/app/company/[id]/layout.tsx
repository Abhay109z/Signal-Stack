import { notFound } from "next/navigation";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { Companies, Profiles, Stats } from "@/lib/db/repos";
import { CompanyTabs } from "@/components/company-tabs";

export const dynamic = "force-dynamic";

export default async function CompanyLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const company = await Companies.get(id);
  if (!company) notFound();

  const [profile, stats] = await Promise.all([Profiles.get(id), Stats.forCompany(id)]);

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <header className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight text-ink">{company.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint">
              <a href={company.website} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1">
                {company.website.replace(/^https?:\/\//, "")} <ExternalLink size={11} />
              </a>
              {company.industry && <span>· {company.industry}</span>}
              <span>· {stats.approved} approved sources</span>
              <span>· {stats.signals} signals</span>
            </div>
          </div>
          <Link href="/" className="text-xs text-faint hover:text-muted">
            ← All companies
          </Link>
        </div>
        {profile?.one_liner && <p className="mt-2 max-w-3xl text-sm text-muted">{profile.one_liner}</p>}
      </header>

      <CompanyTabs companyId={id} />
      <div className="pt-6">{children}</div>
    </div>
  );
}
