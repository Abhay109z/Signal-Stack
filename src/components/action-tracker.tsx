"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { patch } from "@/lib/client";
import { Chip, Empty } from "@/components/ui";
import type { ActionItem } from "@/lib/types";

const NEXT: Record<ActionItem["status"], ActionItem["status"]> = {
  open: "in_progress",
  in_progress: "done",
  done: "open",
};

const TONE: Record<ActionItem["status"], "warn" | "brand" | "ok"> = {
  open: "warn",
  in_progress: "brand",
  done: "ok",
};

export function ActionTracker({ companyId, initial }: { companyId: string; initial: ActionItem[] }) {
  const [actions, setActions] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function cycle(a: ActionItem) {
    const status = NEXT[a.status];
    setBusy(a.id);
    setError(null);
    // optimistic
    setActions((prev) => prev.map((x) => (x.id === a.id ? { ...x, status } : x)));
    try {
      await patch(`/api/companies/${companyId}/actions`, { actionId: a.id, status });
    } catch (err) {
      setActions((prev) => prev.map((x) => (x.id === a.id ? { ...x, status: a.status } : x)));
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (!actions.length) return <Empty>No actions tracked yet.</Empty>;

  return (
    <div className="space-y-2">
      {error && <p className="text-xs text-danger">Couldn't save that change: {error}</p>}
      <ul className="space-y-2">
        {actions.map((a) => (
          <li key={a.id} className="flex items-start gap-3 rounded-xl border border-line px-3.5 py-3">
            <button
              onClick={() => cycle(a)}
              disabled={busy === a.id}
              title="Click to advance status"
              className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border transition ${
                a.status === "done" ? "border-ok bg-ok/15 text-ok" : "border-line text-transparent hover:border-brand"
              }`}
            >
              {busy === a.id ? <Loader2 size={11} className="animate-spin text-faint" /> : <Check size={12} />}
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-sm font-medium ${a.status === "done" ? "text-faint line-through" : "text-ink"}`}>{a.title}</span>
                <Chip tone={TONE[a.status]}>{a.status.replace("_", " ")}</Chip>
                <Chip>{a.priority}</Chip>
              </div>
              {a.reason && <p className="mt-1 text-xs text-muted">{a.reason}</p>}
              {a.owner && <p className="mt-0.5 text-[11px] text-faint">Owner: {a.owner}</p>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
