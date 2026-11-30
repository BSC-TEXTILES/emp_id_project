import { requirePageUser } from "@bsc/backend/lib/auth";
import { Metadata } from "next";
import { JobApplicationManager } from "@/components/recruitment/job-application-manager";

export const metadata: Metadata = {
  title: "Recruitment & Job Applications | BSC HRMS",
  description: "Track candidate applications, schedule interviews, and onboard employees with automated QR code generation.",
};

export const dynamic = "force-dynamic";

export default async function JobApplicationsPage() {
  await requirePageUser("job_applications.view");
  return (
    <div className="space-y-6">
      <JobApplicationManager />
    </div>
  );
}
