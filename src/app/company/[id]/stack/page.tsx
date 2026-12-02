import { Competitors, Sources } from "@/lib/db/repos";
import { SignalStackView } from "@/components/signal-stack-view";

export const dynamic = "force-dynamic";

export default async function StackPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [sources, competitors] = await Promise.all([Sources.list(id), Competitors.list(id)]);
  return <SignalStackView companyId={id} initialSources={sources} initialCompetitors={competitors} />;
}
