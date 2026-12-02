import { Briefs } from "@/lib/db/repos";

/**
 * Plain-text export of a brief — what you'd paste into an email client or
 * download as a file. Markdown, not HTML, so it survives copy/paste intact.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ briefId: string }> }) {
  const { briefId } = await params;
  const brief = await Briefs.get(briefId);
  if (!brief) return new Response("Brief not found", { status: 404 });
  const slug = brief.kind === "monthly_audit" ? "source-audit" : "monday-brief";
  return new Response(brief.markdown ?? "", {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": `attachment; filename="${slug}-${briefId.slice(-8)}.md"`,
    },
  });
}
