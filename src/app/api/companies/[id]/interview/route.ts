import { Companies, Profiles, Questions } from "@/lib/db/repos";
import { answerQuestion, finaliseInterview, startInterview } from "@/lib/pipeline";
import { guard, ok, fail, readId } from "@/lib/api";

/**
 * One route for the whole interview lifecycle. The client drives it with an
 * `action` field, which keeps the flow (ask → answer → follow-up → finish) in
 * one place instead of scattering it across endpoints.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const company = await Companies.get(id);
    if (!company) return fail("Company not found", 404);
    const questions = await Questions.list(id);
    const answered = questions.filter((q) => q.answer || q.skipped).length;
    const next = questions.find((q) => !q.skipped && (q.answer === null || q.answer === undefined)) ?? null;
    return ok({ questions, next, answered, total: questions.length, complete: !next });
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return guard(async () => {
    const id = await readId(params);
    const company = await Companies.get(id);
    if (!company) return fail("Company not found", 404);

    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      questionId?: string;
      answer?: string;
      skip?: boolean;
    };

    switch (body.action) {
      case "start": {
        const state = await startInterview(id);
        const answered = state.questions.filter((q) => q.answer || q.skipped).length;
        return ok({ ...state, answered, total: state.questions.length, complete: !state.next });
      }
      case "answer": {
        if (!body.questionId) return fail("questionId is required.");
        const state = await answerQuestion(id, body.questionId, { answer: body.answer, skip: body.skip });
        return ok(state);
      }
      case "edit": {
        // Editing an earlier answer — same write path, no follow-up generation.
        if (!body.questionId) return fail("questionId is required.");
        await Questions.update(body.questionId, {
          answer: (body.answer ?? "").trim() || null,
          skipped: 0,
          answered_at: new Date().toISOString(),
        } as any);
        const questions = await Questions.list(id);
        const next = questions.find((q) => !q.skipped && (q.answer === null || q.answer === undefined)) ?? null;
        return ok({ questions, next, complete: !next });
      }
      case "finalise": {
        const patch = await finaliseInterview(id);
        const profile = await Profiles.get(id);
        return ok({ patch, profile: profile ?? null });
      }
      default:
        return fail("Unknown action. Use start, answer, edit or finalise.");
    }
  });
}
