"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Building2, Loader2 } from "lucide-react";
import { post } from "@/lib/client";

/**
 * Company setup. Submitting runs the initial research pass (fetch the site,
 * build a profile), which takes a few seconds — so the button narrates what it
 * is doing rather than silently hanging.
 */
export function NewCompanyForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    setStep("Reading the website…");
    try {
      const result = await post<{ company: { id: string }; researchError?: string }>("/api/companies", { name, website });
      if (result.researchError) {
        setStep("Company created, but the site could not be read — profile starts empty.");
      }
      router.push(`/company/${result.company.id}`);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
      setStep("");
    }
  }

  return (
    <form id="setup" onSubmit={submit} className="card p-5">
      <div className="mb-4 flex items-center gap-2">
        <Building2 size={16} className="text-brand" />
        <h2 className="text-[15px] font-semibold text-ink">Add a company</h2>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <div>
          <label className="label" htmlFor="name">Company name</label>
          <input
            id="name"
            className="input"
            placeholder="MeetUniversity"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>
        <div>
          <label className="label" htmlFor="website">Website</label>
          <input
            id="website"
            className="input"
            placeholder="https://www.meetuniversity.com"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            required
          />
        </div>
        <div className="flex items-end">
          <button type="submit" className="btn-primary h-[38px] w-full sm:w-auto" disabled={busy}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : null}
            {busy ? "Researching…" : "Research company"}
          </button>
        </div>
      </div>

      {step && <p className="mt-3 text-xs text-faint">{step}</p>}
      {error && <p className="mt-3 text-xs text-danger">{error}</p>}
    </form>
  );
}
