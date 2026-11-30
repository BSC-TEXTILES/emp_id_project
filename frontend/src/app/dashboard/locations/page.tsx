import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { getMasterData } from "@bsc/backend/lib/masters";
import { MasterTable } from "@/components/masters/master-table";

export const dynamic = "force-dynamic";

export default async function LocationsPage() {
  const user = await requirePageUser("masters.manage");
  const data = await getMasterData();

  return (
    <div>
      <div className="mb-5">
        <h1 className="page-title">Locations</h1>
        <p className="page-subtitle">
          Showrooms and offices. Location managers are restricted to the location assigned on their user account.
        </p>
      </div>

      <MasterTable
        type="locations"
        title="Showrooms & Offices"
        description={`${data.locations.length} location(s)`}
        addLabel="Add location"
        canManage={can(user, "masters.manage")}
        canDelete={can(user, "masters.delete")}
        items={data.locations.map((l) => ({
          id: l.id,
          name: l.name,
          code: l.code,
          address: l.address ?? "",
          isActive: l.isActive,
          employees: l._count.employees,
        }))}
        fields={[
          { key: "code", label: "Location code", required: true, hint: "Short code such as BEL, DAV, SHI or HUB." },
          { key: "name", label: "Location name", required: true },
          { key: "address", label: "Address" },
        ]}
        columns={[
          { key: "code", label: "Code" },
          { key: "address", label: "Address" },
          { key: "employees", label: "Employees" },
        ]}
      />

      <div className="mt-4 rounded-lg border border-brand-100 bg-brand-50 px-4 py-3 text-xs leading-relaxed text-brand-900">
        Headquarters access should only be granted to authorised HR staff. Location managers cannot view
        employees assigned to other showrooms.
      </div>
    </div>
  );
}
