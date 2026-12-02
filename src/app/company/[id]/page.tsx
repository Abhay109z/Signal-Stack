import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Profiles, Questions } from "@/lib/db/repos";
import { ProfileEditor } from "@/components/profile-editor";
import { Card, SectionHeading } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function CompanyProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [profile, questions] = await Promise.all([Profiles.get(id), Questions.list(id)]);
  const answered = questions.filter((q) => q.answer || q.skipped).length;
  const interviewDone = questions.length > 0 && questions.every((q) => q.answer || q.skipped);

  return (
    <div className="space-y-5">
      {!interviewDone && (
        <Card className="border-brand/30 bg-brandsoft/40">
          <SectionHeading
            title={questions.length ? "Interview in progress" : "Start with the founder interview"}
            hint={
              questions.length
                ? `${answered} of ${questions.length} answered — finish to sharpen the profile.`
                : "Ten questions generated for this company. They shape the signal stack."
            }
          />
          <Link href={`/company/${id}/interview`} className="btn-primary">
            {questions.length ? "Continue interview" : "Begin interview"} <ArrowRight size={14} />
          </Link>
        </Card>
      )}

      <ProfileEditor companyId={id} profile={profile ?? null} />
    </div>
  );
}
