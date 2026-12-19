import "dotenv/config";
import { MysqlClient } from "../../backend/database/mysql-client";
import { execute, query } from "../../backend/database/connection";
import { todayIst } from "../../backend/lib/date";
import { normalizeMasterName } from "../../backend/lib/dynamic-masters-shared";
import { EMPLOYEE_POSITIONS_MASTER } from "../../backend/lib/employee-positions-data";

export async function seedEmployeePositionsMaster(db: MysqlClient) {
  const today = todayIst();

  // 1. Locations (preserve existing codes/names, insert missing ones)
  let locationsAdded = 0;
  for (const loc of EMPLOYEE_POSITIONS_MASTER.locations) {
    const existing = await db.location.findFirst({
      where: { OR: [{ name: loc.name }, { code: loc.code }] },
      select: { id: true },
    });
    if (!existing) {
      await db.location.create({ data: { name: loc.name, code: loc.code, isActive: true } });
      locationsAdded += 1;
    }
  }

  // 2. Departments
  let departmentsAdded = 0;
  for (let i = 0; i < EMPLOYEE_POSITIONS_MASTER.departments.length; i++) {
    const name = EMPLOYEE_POSITIONS_MASTER.departments[i];
    const existing = await db.department.findFirst({ where: { name }, select: { id: true } });
    if (!existing) {
      await db.department.create({ data: { name, isActive: true, sortOrder: i + 1 } });
      departmentsAdded += 1;
    }
  }

  // 3. Designations
  let designationsAdded = 0;
  for (const name of EMPLOYEE_POSITIONS_MASTER.designations) {
    const existing = await db.designation.findFirst({ where: { name }, select: { id: true } });
    if (!existing) {
      await db.designation.create({ data: { name, isActive: true } });
      designationsAdded += 1;
    }
  }

  // 4. Sections
  let sectionsAdded = 0;
  for (const name of EMPLOYEE_POSITIONS_MASTER.sections) {
    const existing = await db.employeeSection.findFirst({ where: { name }, select: { id: true } });
    if (!existing) {
      await db.employeeSection.create({ data: { name, isActive: true } });
      sectionsAdded += 1;
    }
  }

  // 5. Dynamic masters (cost_center, division, floor, geo_tracking, shift)
  const dynamicGroups: Array<{ category: string; prefix: string; items: readonly string[] }> = [
    { category: "cost_center", prefix: "CST", items: EMPLOYEE_POSITIONS_MASTER.costCenters },
    { category: "division", prefix: "DIV", items: EMPLOYEE_POSITIONS_MASTER.divisions },
    { category: "floor", prefix: "FLR", items: EMPLOYEE_POSITIONS_MASTER.floors },
    { category: "geo_tracking", prefix: "GEO", items: EMPLOYEE_POSITIONS_MASTER.geoTracking },
    { category: "shift", prefix: "SHF", items: EMPLOYEE_POSITIONS_MASTER.shifts },
  ];

  let dynamicAdded = 0;
  for (const group of dynamicGroups) {
    for (let idx = 0; idx < group.items.length; idx++) {
      const name = group.items[idx].trim();
      if (!name) continue;
      const norm = normalizeMasterName(name);
      const existing = await query<{ id: number }[]>(
        `SELECT id FROM dynamic_masters WHERE category = ? AND normalizedName = ? AND scopeKey = 'GLOBAL' LIMIT 1`,
        [group.category, norm],
      );
      if (!existing.length) {
        const code = `${group.prefix}-${String(idx + 1).padStart(3, "0")}`;
        await execute(
          `INSERT INTO dynamic_masters (category, name, normalizedName, code, scopeKey, isActive, businessDate, dateMode)
           VALUES (?, ?, ?, ?, 'GLOBAL', 1, ?, 'AUTO')`,
          [group.category, name, norm, code, today],
        );
        dynamicAdded += 1;
      }
    }
  }

  return { locationsAdded, departmentsAdded, designationsAdded, sectionsAdded, dynamicAdded };
}

if (require.main === module) {
  const db = new MysqlClient();
  seedEmployeePositionsMaster(db)
    .then((res) => {
      console.log("Employee Positions master import complete:", res);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    })
    .finally(async () => {
      await db.$disconnect();
    });
}
