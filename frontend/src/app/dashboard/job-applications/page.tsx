import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { locationWhereFor } from "@bsc/backend/lib/scope";
import { Metadata } from "next";
import { JobApplicationManager } from "@/components/recruitment/job-application-manager";

export const metadata: Metadata = {
  title: "Recruitment & Job Applications | BSC HRMS",
  description: "Track candidate applications, schedule interviews, and onboard employees with automated QR code generation.",
};

export const dynamic = "force-dynamic";

type Option = { id: number; name: string };

export default async function JobApplicationsPage() {
  const user = await requirePageUser("job_applications.view");
  const canManage = can(user, "job_applications.manage");
  const [locations, departments, designations, employmentTypes] = canManage
    ? await Promise.all([
        db.location.findMany({ where: { AND: [{ isActive: true }, locationWhereFor(user)] }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
        db.department.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
        db.designation.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
        db.employmentType.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      ])
    : [[], [], [], []];
  return (
    <div className="space-y-6">
      <JobApplicationManager
        canManage={canManage}
        options={{
          locations: (locations as Array<Option & { code: string }>).map((l) => ({ id: l.id, name: `${l.name} (${l.code})` })),
          departments: departments as Option[],
          designations: designations as Option[],
          employmentTypes: employmentTypes as Option[],
        }}
      />
    </div>
  );
}
