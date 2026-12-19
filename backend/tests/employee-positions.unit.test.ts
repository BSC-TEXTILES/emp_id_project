import { describe, expect, it } from "vitest";
import { EMPLOYEE_POSITIONS_MASTER } from "../lib/employee-positions-data";

describe("Employee Positions Master Data", () => {
  it("contains all 9 categories with exact expected counts and zero blank entries", () => {
    expect(EMPLOYEE_POSITIONS_MASTER.costCenters).toHaveLength(2);
    expect(EMPLOYEE_POSITIONS_MASTER.departments).toHaveLength(18);
    expect(EMPLOYEE_POSITIONS_MASTER.designations).toHaveLength(37);
    expect(EMPLOYEE_POSITIONS_MASTER.divisions).toHaveLength(11);
    expect(EMPLOYEE_POSITIONS_MASTER.floors).toHaveLength(6);
    expect(EMPLOYEE_POSITIONS_MASTER.geoTracking).toHaveLength(2);
    expect(EMPLOYEE_POSITIONS_MASTER.locations).toHaveLength(27);
    expect(EMPLOYEE_POSITIONS_MASTER.sections).toHaveLength(57);
    expect(EMPLOYEE_POSITIONS_MASTER.shifts).toHaveLength(6);

    for (const v of [
      ...EMPLOYEE_POSITIONS_MASTER.costCenters,
      ...EMPLOYEE_POSITIONS_MASTER.departments,
      ...EMPLOYEE_POSITIONS_MASTER.designations,
      ...EMPLOYEE_POSITIONS_MASTER.divisions,
      ...EMPLOYEE_POSITIONS_MASTER.floors,
      ...EMPLOYEE_POSITIONS_MASTER.geoTracking,
      ...EMPLOYEE_POSITIONS_MASTER.sections,
      ...EMPLOYEE_POSITIONS_MASTER.shifts,
    ]) {
      expect(v.trim().length).toBeGreaterThan(0);
    }
  });

  it("has no duplicate names within any category and unique location codes", () => {
    const uniqueCheck = (arr: readonly string[]) => {
      expect(new Set(arr).size).toBe(arr.length);
    };
    uniqueCheck(EMPLOYEE_POSITIONS_MASTER.costCenters);
    uniqueCheck(EMPLOYEE_POSITIONS_MASTER.departments);
    uniqueCheck(EMPLOYEE_POSITIONS_MASTER.designations);
    uniqueCheck(EMPLOYEE_POSITIONS_MASTER.divisions);
    uniqueCheck(EMPLOYEE_POSITIONS_MASTER.floors);
    uniqueCheck(EMPLOYEE_POSITIONS_MASTER.geoTracking);
    uniqueCheck(EMPLOYEE_POSITIONS_MASTER.sections);
    uniqueCheck(EMPLOYEE_POSITIONS_MASTER.shifts);

    const locNames = EMPLOYEE_POSITIONS_MASTER.locations.map((l) => l.name);
    const locCodes = EMPLOYEE_POSITIONS_MASTER.locations.map((l) => l.code);
    uniqueCheck(locNames);
    uniqueCheck(locCodes);
  });
});
