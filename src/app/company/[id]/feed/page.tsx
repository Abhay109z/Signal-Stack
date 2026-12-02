import { Competitors, Signals } from "@/lib/db/repos";
import { FeedView } from "@/components/feed-view";

export const dynamic = "force-dynamic";

export default async function FeedPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [signals, competitors] = await Promise.all([Signals.feed(id, { limit: 200 }), Competitors.list(id)]);
  return (
    <FeedView
      companyId={id}
      initialSignals={signals}
      competitors={competitors.map((c) => ({ id: c.id, name: c.name }))}
    />
  );
}
