"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { slug: "", label: "Profile" },
  { slug: "interview", label: "Interview" },
  { slug: "stack", label: "Signal Stack" },
  { slug: "feed", label: "Intelligence Feed" },
  { slug: "briefs", label: "Monday Brief" },
  { slug: "settings", label: "Settings" },
];

export function CompanyTabs({ companyId }: { companyId: string }) {
  const pathname = usePathname();
  const base = `/company/${companyId}`;

  return (
    <div className="flex gap-1 overflow-x-auto border-b border-line">
      {TABS.map((tab) => {
        const href = tab.slug ? `${base}/${tab.slug}` : base;
        const active = tab.slug ? pathname.startsWith(href) : pathname === base;
        return (
          <Link
            key={tab.slug}
            href={href}
            className={`-mb-px whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-medium transition ${
              active ? "border-brand text-ink" : "border-transparent text-faint hover:text-muted"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
