import { describe, expect, it } from "vitest";
import {
  autoDetectMapping,
  buildOrgMasterTemplate,
  parseMasterUpload,
  sanitizeCsvCell,
} from "../lib/org-master-import";

describe("org master CSV / Excel import & export", () => {
  it("parses CSV uploads and auto-detects master columns", async () => {
    const csv = [
      "Sl No.,Category,Employee Position,Is Active,Department",
      "1,Department,1F - SAREES,Yes,",
      "2,Section,ALLEN SOLLY,Yes,MENS",
      "3,Designation,Sales Executive,Yes,",
    ].join("\n");
    const sheets = await parseMasterUpload(Buffer.from(csv, "utf8"), "masters.csv");
    expect(sheets).toHaveLength(1);
    expect(sheets[0].rows).toHaveLength(3);
    const mapping = autoDetectMapping(sheets[0].headers);
    expect(mapping.category).toBe("Category");
    expect(mapping.name).toBe("Employee Position");
    expect(mapping.isActive).toBe("Is Active");
    expect(mapping.department).toBe("Department");
  });

  it("builds a valid .xlsx import template and parses it back", async () => {
    const buf = await buildOrgMasterTemplate();
    expect(buf.length).toBeGreaterThan(1000);
    const sheets = await parseMasterUpload(buf, "template.xlsx");
    expect(sheets[0].rows.length).toBeGreaterThanOrEqual(7);
  });

  it("detects header row after title banner in Employee Positions sheets", async () => {
    const csv = [
      "Employee Positions,,,",
      "Sl No.,Category,Employee Position,Is Active",
      "1,Cost Center,No,Yes",
      "2,,Yes,Yes",
      "104,Section,,Yes",
      "105,,ALLEN SOLLY,Yes",
    ].join("\n");
    const sheets = await parseMasterUpload(Buffer.from(csv, "utf8"), "positions.csv");
    expect(sheets[0].headers).toEqual(["Sl No.", "Category", "Employee Position", "Is Active"]);
    expect(sheets[0].rows).toHaveLength(4);
  });

  it("protects CSV exports against formula injection", () => {
    expect(sanitizeCsvCell("=CMD()")).toBe("\"'=CMD()\"");
    expect(sanitizeCsvCell("+1234")).toBe("\"'+1234\"");
    expect(sanitizeCsvCell("Normal Dept")).toBe('"Normal Dept"');
  });
});
