import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { getMasterData } from "@bsc/backend/lib/masters";
import { getSettings } from "@bsc/backend/lib/settings";
import { SettingsForm } from "@/components/settings/settings-form";
import { MasterTable } from "@/components/masters/master-table";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requirePageUser("settings.manage");
  const [settings, data] = await Promise.all([getSettings(), getMasterData()]);
  const manage = can(user, "masters.manage");

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">System Settings</h1>
        <p className="page-subtitle">Organisation details, ID rules and master data used throughout the application.</p>
      </div>

      <SettingsForm initial={settings} />

      <div className="grid gap-4 xl:grid-cols-2">
        <MasterTable
          type="designations"
          title="Designations"
          description={`${data.designations.length} designation(s)`}
          addLabel="Add designation"
          canManage={manage}
          canDelete={can(user, "masters.delete")}
          items={data.designations.map((d) => ({ id: d.id, name: d.name, isActive: d.isActive, employees: d._count.employees }))}
          fields={[{ key: "name", label: "Designation name", required: true }]}
          columns={[{ key: "employees", label: "Employees" }]}
        />

        <MasterTable
          type="employment-types"
          title="Employment Types"
          addLabel="Add employment type"
          canManage={manage}
          canDelete={can(user, "masters.delete")}
          items={data.employmentTypes.map((t) => ({ id: t.id, name: t.name, isActive: t.isActive }))}
          fields={[{ key: "name", label: "Employment type", required: true }]}
        />

        <MasterTable
          type="reporting-managers"
          title="Reporting Managers"
          addLabel="Add manager"
          canManage={manage}
          canDelete={can(user, "masters.delete")}
          items={data.reportingManagers.map((m) => ({ id: m.id, name: m.name, isActive: m.isActive, mobile: m.mobile ?? "" }))}
          fields={[
            { key: "name", label: "Manager name", required: true },
            { key: "mobile", label: "Mobile number" },
          ]}
          columns={[{ key: "mobile", label: "Mobile" }]}
        />

        <MasterTable
          type="document-categories"
          title="Document Categories"
          addLabel="Add category"
          canManage={manage}
          canDelete={can(user, "masters.delete")}
          items={data.documentCategories.map((c) => ({ id: c.id, name: c.name, isActive: c.isActive, sortOrder: c.sortOrder }))}
          fields={[
            { key: "name", label: "Category name", required: true },
            { key: "sortOrder", label: "Sort order", type: "number" },
          ]}
        />

        <MasterTable
          type="employee-statuses"
          idKey="code"
          title="Employee Statuses"
          description="Lifecycle statuses available on employee records."
          addLabel="Add status"
          canManage={manage}
          canDelete={can(user, "masters.delete")}
          allowDelete={false}
          items={data.employeeStatuses.map((s) => ({ id: s.code, name: s.name, isActive: s.isActive, sortOrder: s.sortOrder }))}
          fields={[
            { key: "code", label: "Status code", required: true, hint: "Uppercase, e.g. PROBATION" },
            { key: "name", label: "Display name", required: true },
            { key: "sortOrder", label: "Sort order", type: "number" },
          ]}
        />

        <MasterTable
          type="registration-statuses"
          idKey="code"
          title="Registration Statuses"
          description="Labels shown on employee registrations."
          addLabel="Add status"
          canManage={manage}
          canDelete={can(user, "masters.delete")}
          allowDelete={false}
          items={data.registrationStatuses.map((s) => ({ id: s.code, name: s.name, isActive: s.isActive, sortOrder: s.sortOrder }))}
          fields={[
            { key: "code", label: "Status code", required: true },
            { key: "name", label: "Display name", required: true },
            { key: "sortOrder", label: "Sort order", type: "number" },
          ]}
        />
      </div>

      <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs leading-relaxed text-slate-600">
        <p className="font-medium text-slate-800">Security notes</p>
        <p className="mt-1">
          Passwords are hashed with Argon2id. Sessions expire after 30 minutes of inactivity and are revoked on
          logout or deactivation. Uploaded files are stored outside the public web root and served only to
          authenticated users with document permissions.
        </p>
      </div>
    </div>
  );
}
