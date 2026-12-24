import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BSC_RETAIL_SECTIONS, EMPLOYEE_POSITIONS_MASTER } from "../lib/employee-positions-data";

const standaloneSectionRow = {
  id: 101,
  name: "ARTMIX SECTION",
  code: null,
  nameKn: null,
  isActive: true,
  departmentId: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
  _count: { employees: 4, subsections: 0 },
  subsections: [],
};

describe("BSC Retail Sections Master Data & Migration", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("contains all 37 BSC retail sections with no case-insensitive duplicates", () => {
    expect(BSC_RETAIL_SECTIONS).toHaveLength(37);
    const normalized = new Set(BSC_RETAIL_SECTIONS.map((name) => name.trim().toUpperCase()));
    expect(normalized.size).toBe(37);
    for (const section of BSC_RETAIL_SECTIONS) {
      expect(EMPLOYEE_POSITIONS_MASTER.sections.map((s) => s.trim().toUpperCase())).toContain(section);
    }
  });

  it("embeds all 37 retail sections in migration 031_bsc_retail_sections.sql and migrations.generated.json", () => {
    const repoRoot = path.resolve(__dirname, "../..");
    const migrationPath = path.join(repoRoot, "backend", "database", "migrations", "031_bsc_retail_sections.sql");
    const generatedPath = path.join(repoRoot, "backend", "database", "migrations.generated.json");

    const migrationSql = fs.readFileSync(migrationPath, "utf8");
    for (const section of BSC_RETAIL_SECTIONS) {
      expect(migrationSql).toContain(`'${section}'`);
    }

    const generated = JSON.parse(fs.readFileSync(generatedPath, "utf8")) as Array<{
      id?: string;
      name?: string;
      filename?: string;
      sql?: string;
    }>;
    const entry = generated.find(
      (item) =>
        item.id === "031_bsc_retail_sections" ||
        item.name === "031_bsc_retail_sections.sql" ||
        item.filename === "031_bsc_retail_sections.sql" ||
        (typeof item.sql === "string" && item.sql.includes("ARTMIX SECTION")),
    );
    expect(entry).toBeDefined();
  });

  it("returns standalone retail sections without a department in getOrgHierarchy().unassignedSections", async () => {
    const emptyDelegate = {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    };
    const dbMock = {
      location: emptyDelegate,
      floor: emptyDelegate,
      department: emptyDelegate,
      designation: emptyDelegate,
      employeeSection: {
        findMany: vi.fn().mockResolvedValue([standaloneSectionRow]),
        count: vi.fn().mockResolvedValue(1),
      },
      subsection: emptyDelegate,
    };
    vi.doMock("../lib/db", () => ({
      db: dbMock,
      ensureDbSynced: vi.fn(async () => undefined),
    }));

    const { getOrgHierarchy } = await import("../lib/org");
    const hierarchy = await getOrgHierarchy();
    expect(hierarchy.departments).toEqual([]);
    expect(hierarchy.unassignedSections).toHaveLength(1);
    expect(hierarchy.unassignedSections[0]).toMatchObject({
      id: 101,
      name: "ARTMIX SECTION",
      departmentId: null,
    });
  });
});
