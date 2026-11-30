import { describe, expect, it } from "vitest";
import { SECTION_KEYS, keepLocked, redactEmployee, sectionAccess, sectionPermission } from "../lib/sections";
import { MODULES, grantsToPermissionKeys, isValidGrant, permissionKeysToGrants, resolveGrants } from "../lib/modules";

const base = { isSuperAdmin: false, role: [], teams: [], userGrants: [], userDenies: [] };
const userWith = (grants: string[]) => ({ roleCode: "USER", permissions: grantsToPermissionKeys(resolveGrants({ ...base, role: grants })) });

const employee = {
  id: 1604,
  employeeCode: "1604",
  fullName: "Gagan CB",
  statusCode: "ACTIVE",
  dateOfBirth: new Date("2002-01-01"),
  mobile: "9000000000",
  fatherName: "Father",
  bankName: "SBI",
  accountNumberMasked: "XXXX1234",
  aadhaarMasked: "XXXX-XXXX-1234",
  uanNumber: "100200300",
  documents: [{ id: 1 }],
  photoPath: "employees/1604/p.jpg",
  department: { name: "Sarees" },
};

describe("section registry", () => {
  it("registers view and edit for every profile section", () => {
    for (const key of SECTION_KEYS) {
      expect(isValidGrant(`profile_${key}:view`)).toBe(true);
      expect(isValidGrant(`profile_${key}:edit`)).toBe(true);
    }
    expect(MODULES.filter((m) => m.group === "Employee Profile Sections")).toHaveLength(SECTION_KEYS.length);
  });

  it("adds independent Download and Print actions", () => {
    expect(grantsToPermissionKeys(["employee_documents:download"])).toEqual(["documents.download"]);
    expect(grantsToPermissionKeys(["qr_cards:print"])).toEqual(["qr.print"]);
    expect(grantsToPermissionKeys(["employee_documents:view"])).not.toContain("documents.download");
  });

  it("existing roles keep what they had: view/edit imply every section, view implies download/print", () => {
    const grants = permissionKeysToGrants(["employees.view", "employees.edit", "documents.view", "qr.view"]);
    for (const key of SECTION_KEYS) {
      expect(grants).toContain(`profile_${key}:view`);
      expect(grants).toContain(`profile_${key}:edit`);
    }
    expect(grants).toContain("employee_documents:download");
    expect(grants).toContain("qr_cards:print");
  });
});

describe("Gagan: personal + documents, no salary", () => {
  const gagan = userWith(["employee_profile:view", "profile_personal:view", "profile_documents:view", "profile_contact:view", "profile_contact:edit"]);
  const access = sectionAccess(gagan);

  it("resolves the sections independently", () => {
    expect([...access.view].sort()).toEqual(["contact", "documents", "personal"]);
    expect([...access.edit]).toEqual(["contact"]);
  });

  it("removes salary, bank and ID numbers from the data itself", () => {
    const out = redactEmployee(employee, access);
    expect(out.bankName).toBe("");
    expect(out.accountNumberMasked).toBe("");
    expect(out.aadhaarMasked).toBe("");
    expect(out.uanNumber).toBe("");
    expect(out.photoPath).toBe("");
    expect(out.department).toBeNull();
    expect(out.fatherName).toBe("");
    expect(out.hiddenSections).toContain("salary");
  });

  it("keeps identity and permitted sections", () => {
    const out = redactEmployee(employee, access);
    expect(out).toMatchObject({ id: 1604, employeeCode: "1604", fullName: "Gagan CB", statusCode: "ACTIVE", mobile: "9000000000" });
    expect(out.documents).toHaveLength(1);
    expect(out.dateOfBirth).toEqual(employee.dateOfBirth);
  });

  it("a tampered update cannot change locked sections", () => {
    const body: Record<string, unknown> = { mobile: "9111111111", bankName: "Hacked Bank", accountNumber: "999", fatherName: "X", dateOfBirth: "1990-01-01" };
    const locked = keepLocked(body, employee, access);
    expect(body.mobile).toBe("9111111111"); // contact: editable
    expect(body.bankName).toBe("SBI");
    expect(body.fatherName).toBe("Father");
    expect(body.dateOfBirth).toBe("2002-01-01");
    expect("accountNumber" in body).toBe(false);
    expect(locked).toEqual(expect.arrayContaining(["bankName", "accountNumber", "fatherName", "dateOfBirth"]));
  });
});

describe("rules", () => {
  it("edit without view is not granted", () => {
    const a = sectionAccess(userWith(["profile_salary:edit"]));
    expect(a.edit.has("salary")).toBe(false);
  });

  it("no section access is granted by default", () => {
    const a = sectionAccess(userWith([]));
    expect(a.view.size + a.edit.size).toBe(0);
  });

  it("an individual DENY removes a section the role grants", () => {
    const perms = grantsToPermissionKeys(resolveGrants({ ...base, role: ["profile_salary:view"], userDenies: ["profile_salary:view"] }));
    expect(perms).not.toContain(sectionPermission("salary", "view"));
  });

  it("Super Admin sees and edits every section", () => {
    const a = sectionAccess({ roleCode: "SUPER_ADMIN", permissions: [] });
    expect(a.view.size).toBe(SECTION_KEYS.length);
    expect(a.edit.size).toBe(SECTION_KEYS.length);
  });
});

describe("lists and search", () => {
  it("hidden sections are not searchable or filterable", async () => {
    const { employeeSearchOr, allowedFilters } = await import("../lib/sections");
    const a = sectionAccess(userWith(["profile_personal:view"]));
    expect(employeeSearchOr("900", a)).toEqual([{ employeeCode: { contains: "900" } }, { fullName: { contains: "900" } }]);
    expect(allowedFilters(a)).toEqual({ organisation: false, employment: false });
    const full = sectionAccess({ roleCode: "SUPER_ADMIN", permissions: [] });
    expect(employeeSearchOr("900", full)).toHaveLength(4);
  });
});
