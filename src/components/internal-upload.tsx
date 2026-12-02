"use client";

import { useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { api } from "@/lib/client";

/**
 * Internal intelligence intake. We send the file straight to the server, which
 * extracts text (CSV/Excel/PDF/text) and pulls out objections, lost-deal
 * reasons and product requests as their own signals.
 */
export function InternalUpload({ companyId, onDone }: { companyId: string; onDone?: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const data = await api<{ findings: number; summary: string }>(`/api/companies/${companyId}/upload`, {
        method: "POST",
        body: form,
      });
      setResult(`${data.findings ?? 0} findings extracted — ${data.summary ?? ""}`);
      onDone?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="card p-5">
      <h2 className="text-[15px] font-semibold text-ink">Internal intelligence</h2>
      <p className="mt-0.5 text-xs text-faint">
        Upload CRM exports, sales-call notes, support threads or feedback. CSV, Excel, PDF and text are supported (up to 8 MB).
      </p>

      <label className="mt-4 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line px-4 py-6 text-sm text-muted transition hover:border-brand">
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
        {busy ? "Analysing document…" : "Choose a file to upload"}
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          accept=".csv,.xlsx,.xls,.pdf,.txt,.md,.log,.tsv"
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
        />
      </label>

      {result && <p className="mt-3 text-xs text-ok">{result}</p>}
      {error && <p className="mt-3 text-xs text-danger">{error}</p>}
    </div>
  );
}
