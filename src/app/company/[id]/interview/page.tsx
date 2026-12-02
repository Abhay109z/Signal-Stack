import { InterviewPanel } from "@/components/interview-panel";

export const dynamic = "force-dynamic";

export default async function InterviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InterviewPanel companyId={id} />;
}
