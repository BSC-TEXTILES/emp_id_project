import { Metadata } from "next";
import { EmployeePortalView } from "@/components/portal/employee-portal-view";

export const metadata: Metadata = {
  title: "Employee Document & Service Portal | BSC HRMS",
  description: "View and manage your employee profile, uploaded documents, statutory PF/ESI, bank passbook, and digital ID card.",
};

export default function EmployeePortalPage() {
  return (
    <div className="py-6 px-4 sm:px-6 lg:px-8">
      <EmployeePortalView />
    </div>
  );
}
