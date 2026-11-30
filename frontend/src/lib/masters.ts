import { prisma } from "./db";
import type { RegistrationOptions } from "./registration-options";

export type { RegistrationOptions };

export async function getRegistrationOptions(): Promise<RegistrationOptions> {
  const [departments, sections, subsections, floors, designations, locations, employmentTypes, reportingManagers] =
    await Promise.all([
      prisma.department.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, nameKn: true, storeId: true, floorId: true },
      }),
      prisma.employeeSection.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, nameKn: true, departmentId: true },
      }),
      prisma.subsection.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, nameKn: true, sectionId: true },
      }),
      prisma.floor.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, locationId: true },
      }),
      prisma.designation.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      prisma.location.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, nameKn: true, code: true },
      }),
      prisma.employmentType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      prisma.reportingManager.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    ]);

  return { departments, sections, subsections, floors, designations, locations, employmentTypes, reportingManagers };
}

export async function getMasterData() {
  const [departments, sections, designations, locations, employmentTypes, reportingManagers, employeeStatuses, registrationStatuses, documentCategories] =
    await Promise.all([
      prisma.department.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { employees: true, sections: true } } } }),
      prisma.employeeSection.findMany({ orderBy: { name: "asc" }, include: { department: true, _count: { select: { employees: true } } } }),
      prisma.designation.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { employees: true } } } }),
      prisma.location.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { employees: true } } } }),
      prisma.employmentType.findMany({ orderBy: { name: "asc" } }),
      prisma.reportingManager.findMany({ orderBy: { name: "asc" } }),
      prisma.employeeStatus.findMany({ orderBy: { sortOrder: "asc" } }),
      prisma.registrationStatus.findMany({ orderBy: { sortOrder: "asc" } }),
      prisma.documentCategory.findMany({ orderBy: { sortOrder: "asc" }, include: { _count: { select: { documents: true } } } }),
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
