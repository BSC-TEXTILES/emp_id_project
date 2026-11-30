import { describe, expect, it } from "vitest";
import { SECTION_KEYS } from "../lib/sections";
import {
  ALL_GRANTS,
  ALL_PERMISSION_KEYS,
  MODULES,
  grantsToPermissionKeys,
  isValidGrant,
  permissionKeysToGrants,
  resolveGrants,
} from "../lib/modules";

const base = { isSuperAdmin: false, role: [], teams: [], userGrants: [], userDenies: [] };

describe("module registry", () => {
  it("lists every requested module", () => {
    const labels = MODULES.map((m) => m.label);
    for (const label of [
      "Dashboard", "Analytics", "Activity Overview", "Employee Registration", "Pending Registrations", "Employee Directory",
      "Employee Profile", "Employee Documents", "Self-Service Portal", "QR Code Scanner", "Employee QR Cards", "Reports & Exports",
      "Departments & Sections", "Locations", "Team Management", "Notifications", "User Management", "Roles & Permissions",
      "Audit Logs", "System Settings",
    ]) {
      expect(labels).toContain(label);
    }
  });

  it("rejects unknown or unsupported grants", () => {
    expect(isValidGrant("employee_directory:view")).toBe(true);
    expect(isValidGrant("employee_directory:approve")).toBe(false);
    expect(isValidGrant("nope:view")).toBe(false);
  });

  it("maps grants to the server permission keys the APIs check", () => {
    expect(grantsToPermissionKeys(["employee_profile:edit"])).toEqual(["employees.edit"]);
    expect(ALL_PERMISSION_KEYS).toContain("users.manage");
  });

  it("converts legacy role permissions without losing access", () => {
    const keys = ["employees.view", "documents.view", "documents.upload"];
    const grants = permissionKeysToGrants(keys);
    const result = new Set(grantsToPermissionKeys(grants));
    // Everything the role had, plus what those keys used to imply before
    // section/download access existed (every profile section view, downloads).
    const implied = ["documents.download", ...SECTION_KEYS.map((k) => `employees.section.${k}.view`)];
    expect(result).toEqual(new Set([...keys, ...implied]));
  });
});

describe("permission precedence", () => {
  it("Super Admin has every grant, even with denies", () => {
    expect(resolveGrants({ ...base, isSuperAdmin: true, userDenies: ["users:manage"] })).toEqual(ALL_GRANTS);
  });

  it("role grants are the default", () => {
    expect(resolveGrants({ ...base, role: ["dashboard:view"] })).toEqual(["dashboard:view"]);
  });

  it("team and individual grants add access", () => {
    const out = resolveGrants({ ...base, role: ["dashboard:view"], teams: ["reports:view"], userGrants: ["reports:export"] });
    expect(out).toEqual(expect.arrayContaining(["dashboard:view", "reports:view", "reports:export"]));
  });

  it("an individual restriction beats role and team grants", () => {
    const out = resolveGrants({ ...base, role: ["reports:view"], teams: ["reports:view"], userGrants: ["reports:view"], userDenies: ["reports:view"] });
    expect(out).not.toContain("reports:view");
  });

  it("ignores grants that are not in the registry", () => {
    expect(resolveGrants({ ...base, role: ["bogus:view"] })).toEqual([]);
  });
});
