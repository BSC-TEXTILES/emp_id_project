import { db } from "./db";
import { HttpError } from "./http";

export type OrgSubsection = {
  id: number;
  name: string;
  nameKn: string | null;
  sectionId: number;
  isActive: boolean;
  employeeCount: number;
};

export type OrgSection = {
  id: number;
  name: string;
  nameKn: string | null;
  departmentId: number | null;
  isActive: boolean;
  employeeCount: number;
  subsections: OrgSubsection[];
};

export type OrgDepartment = {
  id: number;
  name: string;
  nameKn: string | null;
  storeId: number | null;
  floorId: number | null;
  isActive: boolean;
  sortOrder: number;
  employeeCount: number;
  sectionCount: number;
  sections: OrgSection[];
};

export type OrgFloor = {
  id: number;
  name: string;
  locationId: number;
  isActive: boolean;
  employeeCount: number;
};

export type OrgStore = {
  id: number;
  name: string;
  nameKn: string | null;
  code: string;
  isActive: boolean;
  isStore: boolean;
};

export type OrgHierarchy = {
  stores: OrgStore[];
  floors: OrgFloor[];
  departments: OrgDepartment[];
  unassignedSections: OrgSection[];
};

/**
 * Loads the complete Store → Floor → Department → Section → Subsection tree
 * plus standalone retail sections (departmentId = null) with employee counts.
 */
export async function getOrgHierarchy(options: { includeInactive?: boolean } = {}): Promise<OrgHierarchy> {
  const activeFilter = options.includeInactive ? {} : { isActive: true };

  const [stores, floors, departments, unassignedSections, subsectionCounts] = await Promise.all([
    db.location.findMany({
      where: options.includeInactive ? {} : { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, nameKn: true, code: true, isActive: true, isStore: true },
    }),
    db.floor.findMany({
      where: activeFilter,
      orderBy: [{ locationId: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, locationId: true, isActive: true, _count: { select: { employees: true } } },
    }),
    db.department.findMany({
      where: activeFilter,
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        nameKn: true,
        storeId: true,
        floorId: true,
        isActive: true,
        sortOrder: true,
        _count: { select: { employees: true } },
        sections: {
          where: activeFilter,
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          select: {
            id: true,
            name: true,
            nameKn: true,
            departmentId: true,
            isActive: true,
            sortOrder: true,
            _count: { select: { employees: true } },
            subsections: {
              where: activeFilter,
              orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
              select: { id: true, name: true, nameKn: true, sectionId: true, isActive: true },
            },
          },
        },
      },
    }),
    db.employeeSection.findMany({
      where: { ...activeFilter, departmentId: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        nameKn: true,
        departmentId: true,
        isActive: true,
        sortOrder: true,
        _count: { select: { employees: true } },
        subsections: {
          where: activeFilter,
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          select: { id: true, name: true, nameKn: true, sectionId: true, isActive: true },
        },
      },
    }),
    db.subsection.findMany({
      where: activeFilter,
      select: { id: true, _count: { select: { employees: true } } },
    }),
  ]);

  const subsectionCountMap = new Map(subsectionCounts.map((row) => [row.id, row._count.employees]));

  const mapSection = (section: any): OrgSection => ({
    id: section.id,
    name: section.name,
    nameKn: section.nameKn,
    departmentId: section.departmentId,
    isActive: section.isActive,
    employeeCount: section._count.employees,
    subsections: section.subsections.map((subsection: any) => ({
      id: subsection.id,
      name: subsection.name,
      nameKn: subsection.nameKn,
      sectionId: subsection.sectionId,
      isActive: subsection.isActive,
      employeeCount: subsectionCountMap.get(subsection.id) ?? 0,
    })),
  });

  return {
    stores: stores.map((store) => ({
      id: store.id,
      name: store.name,
      nameKn: store.nameKn,
      code: store.code,
      isActive: store.isActive,
      isStore: store.isStore,
    })),
    floors: floors.map((floor) => ({
      id: floor.id,
      name: floor.name,
      locationId: floor.locationId,
      isActive: floor.isActive,
      employeeCount: floor._count.employees,
    })),
    departments: departments.map((department) => ({
      id: department.id,
      name: department.name,
      nameKn: department.nameKn,
      storeId: department.storeId,
      floorId: department.floorId,
      isActive: department.isActive,
      sortOrder: department.sortOrder,
      employeeCount: department._count.employees,
      sectionCount: department.sections.length,
      sections: department.sections.map(mapSection),
    })),
    unassignedSections: unassignedSections.map(mapSection),
  };
}

export type OrgAssignmentInput = {
  storeId?: number | null;
  floorId?: number | null;
  departmentId?: number | null;
  sectionId?: number | null;
  subsectionId?: number | null;
};

export type ResolvedAssignment = {
  storeId: number | null;
  floorId: number | null;
  departmentId: number | null;
  sectionId: number | null;
  subsectionId: number | null;
};

function fail(field: string, message: string): never {
  throw new HttpError(422, message, { [field]: message });
}

/**
 * Validates a Store → Floor → Department → Section → Subsection assignment.
 *
 * - Parent ids are inferred from a supplied child when omitted.
 * - Every referenced record must exist and be active for a *new* assignment.
 * - `existing` lets an employee keep a now-inactive assignment while editing
 *   unrelated fields.
 */
export async function resolveOrgAssignment(
  input: OrgAssignmentInput,
  options: { existing?: OrgAssignmentInput | null } = {},
): Promise<ResolvedAssignment> {
  const existing = options.existing ?? {};
  const allowInactive = (id: number | null | undefined, current: number | null | undefined) =>
    id != null && current != null && id === current;

  let { storeId, floorId, departmentId, sectionId } = input;
  const { subsectionId } = input;

  if (subsectionId != null) {
    const subsection = await db.subsection.findUnique({
      where: { id: subsectionId },
      include: { section: { include: { department: true } } },
    });
    if (!subsection) fail("subsectionId", "Selected subsection does not exist");
    if (!subsection.isActive && !allowInactive(subsectionId, existing.subsectionId)) {
      fail("subsectionId", "Selected subsection is inactive and cannot be assigned");
    }
    if (sectionId != null && subsection.sectionId !== sectionId) {
      fail("subsectionId", "Selected subsection does not belong to the chosen section");
    }
    sectionId = subsection.sectionId;
    if (subsection.section.departmentId != null) {
      if (departmentId != null && subsection.section.departmentId !== departmentId) {
        fail("subsectionId", "Selected subsection belongs to a different department");
      }
      departmentId = subsection.section.departmentId;
    }
  }

  if (sectionId != null) {
    const section = await db.employeeSection.findUnique({ where: { id: sectionId } });
    if (!section) fail("sectionId", "Selected section does not exist");
    if (!section.isActive && !allowInactive(sectionId, existing.sectionId)) {
      fail("sectionId", "Selected section is inactive and cannot be assigned");
    }
    if (departmentId != null && section.departmentId != null && section.departmentId !== departmentId) {
      fail("sectionId", "Selected section does not belong to the chosen department");
    }
    if (departmentId == null && section.departmentId != null) departmentId = section.departmentId;
  }

  let departmentStoreId: number | null | undefined;
  let departmentFloorId: number | null | undefined;
  if (departmentId != null) {
    const department = await db.department.findUnique({ where: { id: departmentId } });
    if (!department) fail("departmentId", "Selected department does not exist");
    if (!department.isActive && !allowInactive(departmentId, existing.departmentId)) {
      fail("departmentId", "Selected department is inactive and cannot be assigned");
    }
    departmentStoreId = department.storeId;
    departmentFloorId = department.floorId;
    if (department.storeId != null) {
      if (storeId != null && department.storeId !== storeId) {
        fail("departmentId", "Selected department is not available at the chosen store");
      }
      storeId = department.storeId;
    }
    if (department.floorId != null) {
      if (floorId != null && department.floorId !== floorId) {
        fail("departmentId", "Selected department is not available on the chosen floor");
      }
      floorId = department.floorId;
    }
  }

  if (floorId != null) {
    const floor = await db.floor.findUnique({ where: { id: floorId } });
    if (!floor) fail("floorId", "Selected floor does not exist");
    if (!floor.isActive && !allowInactive(floorId, existing.floorId)) {
      fail("floorId", "Selected floor is inactive and cannot be assigned");
    }
    if (storeId != null && floor.locationId !== storeId) {
      fail("floorId", "Selected floor does not belong to the chosen store");
    }
    if (storeId == null) storeId = floor.locationId;
  }

  if (storeId != null) {
    const store = await db.location.findUnique({ where: { id: storeId } });
    if (!store) fail("storeId", "Selected store does not exist");
    if (!store.isActive && !allowInactive(storeId, existing.storeId)) {
      fail("storeId", "Selected store is inactive and cannot be assigned");
    }
  }

  void departmentStoreId;
  void departmentFloorId;

  if (subsectionId != null && sectionId == null) {
    fail("sectionId", "Select a section before choosing a subsection");
  }

  return {
    storeId: storeId ?? null,
    floorId: floorId ?? null,
    departmentId: departmentId ?? null,
    sectionId: sectionId ?? null,
    subsectionId: subsectionId ?? null,
  };
}

/** Human readable path used in assignment history, e.g. "Sarees › Saree Collection › Silk". */
export function assignmentPathLabel(parts: {
  department?: { name: string } | null;
  section?: { name: string } | null;
  subsection?: { name: string } | null;
}): string {
  return [parts.department?.name, parts.section?.name, parts.subsection?.name].filter(Boolean).join(" › ");
}

export async function resolveAssignmentPath(assignment: OrgAssignmentInput): Promise<string> {
  const [department, section, subsection] = await Promise.all([
    assignment.departmentId ? db.department.findUnique({ where: { id: assignment.departmentId }, select: { name: true } }) : null,
    assignment.sectionId ? db.employeeSection.findUnique({ where: { id: assignment.sectionId }, select: { name: true } }) : null,
    assignment.subsectionId ? db.subsection.findUnique({ where: { id: assignment.subsectionId }, select: { name: true } }) : null,
  ]);
  return assignmentPathLabel({ department, section, subsection }) || "Unassigned";
}
