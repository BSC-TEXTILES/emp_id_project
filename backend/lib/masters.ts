import { db, ensureDbSynced } from "./db";
import type { RegistrationOptions } from "./registration-options";

export type { RegistrationOptions };

export async function getRegistrationOptions(): Promise<RegistrationOptions> {
  await ensureDbSynced().catch(() => undefined);
  const [departments, sections, subsections, floors, designations, locations, employmentTypes, reportingManagers] =
    await Promise.all([
      db.department.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, nameKn: true, storeId: true, floorId: true },
      }),
      db.employeeSection.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, nameKn: true, departmentId: true },
      }),
      db.subsection.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, nameKn: true, sectionId: true },
      }),
      db.floor.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, locationId: true },
      }),
      db.designation.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      db.location.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, nameKn: true, code: true },
      }),
      db.employmentType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      db.reportingManager.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    ]);

  return { departments, sections, subsections, floors, designations, locations, employmentTypes, reportingManagers };
}

export async function getMasterData() {
  const [departments, sections, designations, locations, employmentTypes, reportingManagers, employeeStatuses, registrationStatuses, documentCategories] =
    await Promise.all([
      db.department.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { employees: true, sections: true } } } }),
      db.employeeSection.findMany({ orderBy: { name: "asc" }, include: { department: true, _count: { select: { employees: true } } } }),
      db.designation.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { employees: true } } } }),
      db.location.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { employees: true } } } }),
      db.employmentType.findMany({ orderBy: { name: "asc" } }),
      db.reportingManager.findMany({ orderBy: { name: "asc" } }),
      db.employeeStatus.findMany({ orderBy: { sortOrder: "asc" } }),
      db.registrationStatus.findMany({ orderBy: { sortOrder: "asc" } }),
      db.documentCategory.findMany({ orderBy: { sortOrder: "asc" }, include: { _count: { select: { documents: true } } } }),
    ]);
  return {
    departments,
    sections,
    designations,
    locations,
    employmentTypes,
    reportingManagers,
    employeeStatuses,
    registrationStatuses,
    documentCategories,
  };
}

export type MasterData = Awaited<ReturnType<typeof getMasterData>>;
