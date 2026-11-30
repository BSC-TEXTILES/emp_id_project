import { Metadata } from "next";
import { JobApplicationManager } from "@/components/recruitment/job-application-manager";

export const metadata: Metadata = {
  title: "Recruitment & Job Applications | BSC HRMS",
  description: "Track candidate applications, schedule interviews, and onboard employees with automated QR code generation.",
};

export default function JobApplicationsPage() {
  return (
    <div className="space-y-6">
      <JobApplicationManager />
    </div>
  );
}
