"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileText, Loader2, ShieldCheck } from "lucide-react";
import { post } from "@/lib/client";

export function BriefComposer({ companyId }: { companyId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function generate(kind: "weekly" | "audit") {
    setBusy(kind);
    setError(null);
    setNote(null);
    try {
      if (kind === "weekly") {
        const result = await post<{ briefId: string }>(`/api/companies/${companyId}/briefs`, { kind });
        router.push(`/company/${companyId}/briefs/${result.briefId}`);
      } else {
        await post(`/api/companies/${companyId}/briefs`, { kind });
        setNote("Source audit complete — see the history below.");
        router.refresh();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="card p-5">
      <h2 className="text-[15px] font-semibold text-ink">Compose</h2>
      <p className="mt-0.5 text-xs text-faint">
        The brief is written from this week's signals only. Empty categories are stated as empty — nothing is invented to fill space.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn-primary" onClick={() => generate("weekly")} disabled={busy !== null}>
          {busy === "weekly" ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
          Generate Monday Morning Brief
        </button>
        <button className="btn-soft" onClick={() => generate("audit")} disabled={busy !== null}>
          {busy === "audit" ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
          Run monthly source audit
        </button>
      </div>
      {note && <p className="mt-3 text-xs text-ok">{note}</p>}
      {error && <p className="mt-3 text-xs text-danger">{error}</p>}
    </div>
  );
}
