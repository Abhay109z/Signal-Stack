"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Circle, CornerDownRight, Loader2, ListChecks, SkipForward } from "lucide-react";
import { api, post } from "@/lib/client";
import { Card, Chip, SectionHeading, Spinner } from "@/components/ui";
import type { InterviewQuestion } from "@/lib/types";

interface InterviewState {
  questions: InterviewQuestion[];
  next: InterviewQuestion | null;
  answered: number;
  total: number;
  complete: boolean;
}

export function InterviewPanel({ companyId, onDone }: { companyId: string; onDone?: () => void }) {
  const [state, setState] = useState<InterviewState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);

  const base = `/api/companies/${companyId}/interview`;

  const load = useCallback(async () => {
    try {
      const data = await api<InterviewState>(base);
      setState(data);
      setAnswer("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    load();
  }, [load]);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const data = await post<InterviewState>(base, { action: "start" });
      setState(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(skip = false) {
    if (!state) return;
    const target = editingId ?? state.next?.id;
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const action = editingId ? "edit" : "answer";
      const data = await post<InterviewState>(base, { action, questionId: target, answer: skip ? undefined : answer, skip });
      setState((prev) => (prev ? { ...prev, ...data, answered: data.questions.filter((q) => q.answer || q.skipped).length, total: data.questions.length } : data));
      setAnswer("");
      setEditingId(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function finalise() {
    setBusy(true);
    setError(null);
    try {
      await post(base, { action: "finalise" });
      setFinished(true);
      onDone?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Card><Spinner /> <span className="ml-2 text-sm text-faint">Loading interview…</span></Card>;

  if (!state) return <Card><p className="text-sm text-danger">{error || "Could not load the interview."}</p></Card>;

  // Not started yet.
  if (!state.questions.length) {
    return (
      <Card>
        <SectionHeading
          title="Adaptive founder interview"
          hint="Ten questions written for this company — not a fixed template. One at a time, follow-ups where useful, skip anything confidential."
        />
        <button className="btn-primary" onClick={start} disabled={busy}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <ListChecks size={14} />} Generate questions
        </button>
        {error && <p className="mt-3 text-xs text-danger">{error}</p>}
      </Card>
    );
  }

  const current = editingId ? state.questions.find((q) => q.id === editingId) ?? null : state.next;
  const progress = state.total ? Math.round((state.answered / state.total) * 100) : 0;

  return (
    <div className="space-y-4">
      {/* progress */}
      <div className="flex items-center gap-3">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-elevated">
          <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${progress}%` }} />
        </div>
        <span className="text-xs tabular-nums text-faint">
          {state.answered}/{state.total}
        </span>
      </div>

      {current ? (
        <Card>
          {current.is_followup === 1 && (
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-brand">
              <CornerDownRight size={12} /> Follow-up
            </div>
          )}
          <div className="mb-1 flex items-center gap-2">
            <Chip tone="brand">{current.area}</Chip>
            {editingId && <span className="text-[11px] text-faint">editing a previous answer</span>}
          </div>
          <h3 className="mt-2 text-[15px] font-medium leading-relaxed text-ink">{current.question}</h3>
          {current.rationale && <p className="mt-1 text-xs text-faint">Why we ask: {current.rationale}</p>}

          <textarea
            className="input mt-4 min-h-[120px] resize-y"
            placeholder="Type the founder's answer…"
            value={answer ?? current.answer ?? ""}
            onChange={(e) => setAnswer(e.target.value)}
            disabled={busy}
          />

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button className="btn-primary" onClick={() => submit(false)} disabled={busy || !(answer ?? current.answer ?? "").trim()}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
              {editingId ? "Save" : "Next question"}
            </button>
            {!editingId && (
              <button className="btn-ghost" onClick={() => submit(true)} disabled={busy} title="Skip confidential questions">
                <SkipForward size={14} /> Skip
              </button>
            )}
            {editingId && (
              <button className="btn-ghost" onClick={() => { setEditingId(null); setAnswer(""); }}>
                Cancel
              </button>
            )}
          </div>
          {error && <p className="mt-2 text-xs text-danger">{error}</p>}
        </Card>
      ) : (
        <Card>
          <SectionHeading title="All ten answered" hint="Turn the answers into structured intelligence fields." />
          {finished ? (
            <div className="flex items-center gap-2 text-sm text-ok">
              <CheckCircle2 size={16} /> Profile updated. Next: build the Signal Stack.
            </div>
          ) : (
            <button className="btn-primary" onClick={finalise} disabled={busy}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Finish & build profile
            </button>
          )}
          {error && <p className="mt-2 text-xs text-danger">{error}</p>}
        </Card>
      )}

      {/* transcript */}
      <Card>
        <SectionHeading title="Transcript" hint="Click any answered question to revise it." />
        <ol className="space-y-2">
          {state.questions.map((q, i) => {
            const done = Boolean(q.answer || q.skipped);
            return (
              <li key={q.id}>
                <button
                  onClick={() => {
                    if (!done) return;
                    setEditingId(q.id);
                    setAnswer(q.skipped ? "" : q.answer || "");
                  }}
                  className={`flex w-full gap-2.5 rounded-xl px-3 py-2 text-left transition ${
                    done ? "hover:bg-elevated" : ""
                  } ${editingId === q.id ? "bg-elevated ring-1 ring-brand/30" : ""}`}
                >
                  <span className="mt-0.5 shrink-0">
                    {done ? (
                      <CheckCircle2 size={15} className={q.skipped ? "text-faint" : "text-ok"} />
                    ) : (
                      <Circle size={15} className="text-faint" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] text-faint">{i + 1}. {q.area}</span>
                      {q.is_followup === 1 && <span className="text-[10px] text-brand">follow-up</span>}
                    </span>
                    <span className="block truncate text-sm text-muted">{q.question}</span>
                    {(q.answer || q.skipped) && (
                      <span className="mt-0.5 block truncate text-xs text-faint">
                        {q.skipped ? "skipped (confidential)" : q.answer}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </Card>
    </div>
  );
}
