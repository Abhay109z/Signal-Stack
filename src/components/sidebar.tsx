"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LayoutGrid, Plus, Radar } from "lucide-react";
import { api } from "@/lib/client";
import { ThemeToggle } from "./theme-toggle";

interface CompanyRow {
  id: string;
  name: string;
  industry: string | null;
}

export function Sidebar() {
  const pathname = usePathname();
  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [loadError, setLoadError] = useState(false);

  // Re-read on navigation so a newly added company shows up without a reload.
  useEffect(() => {
    setLoadError(false);
    api<CompanyRow[]>("/api/companies")
      .then((rows) => setCompanies(rows.map((c) => ({ id: c.id, name: c.name, industry: c.industry }))))
      .catch(() => {
        setCompanies([]);
        setLoadError(true);
      });
  }, [pathname]);

  const activeId = pathname.match(/\/company\/([^/]+)/)?.[1];

  return (
    <aside className="sticky top-0 flex h-screen w-16 shrink-0 flex-col border-r border-white/5 bg-rail text-white/70 lg:w-64">
      <Link href="/" className="flex h-16 items-center gap-2.5 px-3 lg:px-5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand text-onbrand">
          <Radar size={18} />
        </span>
        <div className="hidden leading-tight lg:block">
          <div className="text-sm font-semibold text-white">Signal Stack</div>
          <div className="text-[11px] text-white/45">Company intelligence</div>
        </div>
      </Link>

      <nav className="flex-1 overflow-y-auto px-2 lg:px-3">
        <NavItem href="/" icon={<LayoutGrid size={17} />} label="Overview" active={pathname === "/"} />

        <div className="mt-6 hidden px-2 text-[11px] font-semibold uppercase tracking-wide text-white/35 lg:block">
          Companies
        </div>
        <div className="mt-2 space-y-1">
          {companies.map((c) => {
            const active = c.id === activeId;
            return (
              <Link
                key={c.id}
                href={`/company/${c.id}`}
                title={c.name}
                className={`flex items-center gap-2.5 rounded-xl px-2 py-2 text-sm transition lg:px-3 ${
                  active
                    ? "bg-white/[0.09] text-white shadow-[inset_2px_0_0_0_hsl(var(--brand))]"
                    : "text-white/70 hover:bg-white/5 hover:text-white"
                }`}
              >
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white/10 text-[11px] font-semibold text-white">
                  {initials(c.name)}
                </span>
                <span className="hidden min-w-0 flex-1 truncate lg:block">{c.name}</span>
              </Link>
            );
          })}
          {!companies.length && (
            <p className="hidden px-3 py-2 text-xs text-white/35 lg:block">
              {loadError ? "Couldn't load companies — check the server." : "No companies yet — add one to begin."}
            </p>
          )}
        </div>
      </nav>

      <div className="border-t border-white/10 p-2 lg:p-3">
        <Link
          href="/#setup"
          className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-white/70 transition hover:bg-white/5 hover:text-white"
        >
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/5">
            <Plus size={15} />
          </span>
          <span className="hidden lg:block">Add company</span>
        </Link>
        <ThemeToggle />
      </div>
    </aside>
  );
}

function NavItem({ href, icon, label, active }: { href: string; icon: React.ReactNode; label: string; active: boolean }) {
  return (
    <Link
      href={href}
      className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition ${
        active
          ? "bg-white/[0.09] text-white shadow-[inset_2px_0_0_0_hsl(var(--brand))]"
          : "text-white/70 hover:bg-white/5 hover:text-white"
      }`}
    >
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/5">{icon}</span>
      <span className="hidden lg:block">{label}</span>
    </Link>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}
