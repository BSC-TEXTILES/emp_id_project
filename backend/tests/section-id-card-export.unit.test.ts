import { beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import sharp from "sharp";
import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from "@zxing/library";
import type { SessionUser } from "../lib/auth";

function makeAdminUser(overrides: Partial<SessionUser> = {}): SessionUser {
  return {
    id: 1,
    name: "HR Admin",
    email: "hr@bsctextiles.com",
    roleId: 2,
    roleCode: "SUPER_ADMIN",
    roleName: "Super Admin",
    locationId: null,
    locationScoped: false,
    scopeLocationIds: [],
    dataScope: "ALL",
    scopeDepartmentIds: [],
    scopeEmployeeIds: [],
    employeeId: null,
    restricted: false,
    teamId: null,
    grants: [],
    permissions: [
      "exports.view",
      "qr.view",
      "qr.print",
      "masters.manage",
      "employees.view",
      "employees.section.photo.view",
      "employees.section.contact.view",
      "employees.section.address.view",
      "employees.section.personal.view",
      "employees.section.employment.view",
      "employees.section.department.view",
      "employees.section.family.view",
      "employees.section.qr.view",
    ],
    sessionId: "sess-export-1",
    ...overrides,
  };
}

async function decodeQrPng(pngBytes: Uint8Array): Promise<string> {
  const { data, info } = await sharp(Buffer.from(pngBytes))
    .flatten({ background: "#ffffff" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const luminance = new Uint8ClampedArray(info.width * info.height);
  for (let i = 0; i < luminance.length; i++) {
    const o = i * info.channels;
    luminance[i] = (data[o] * 299 + data[o + 1] * 587 + data[o + 2] * 114) / 1000;
  }
  const source = new RGBLuminanceSource(luminance, info.width, info.height);
  const res = new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(source)));
  return res.getText();
}

describe("Section-wise ID Card Details Export (Excel & CSV)", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  function setupMocks() {
    const sections = [
      { id: 10, name: "Kids Wear", departmentId: 1, isActive: true, department: { id: 1, name: "Apparel" } },
      { id: 11, name: "Menswear", departmentId: 1, isActive: true, department: { id: 1, name: "Apparel" } },
      { id: 12, name: "Womenswear", departmentId: 1, isActive: true, department: { id: 1, name: "Apparel" } },
      { id: 13, name: "Home Furnishing", departmentId: 2, isActive: true, department: { id: 2, name: "Home" } },
    ];

    const employees = [
      {
        id: 1,
        employeeCode: "BSC0001",
        fullName: "ANANYA K",
        fatherName: "KUMAR S",
        guardianRelation: "FATHER",
        mobile: "9880000001",
        emergencyContactName: "KUMAR S",
        emergencyContactPhone: "9880000091",
        bloodGroup: "O+",
        dateOfBirth: new Date("1997-05-12"),
        joiningDate: new Date("2022-03-01"),
        photoPath: "photos/1.jpg",
        statusCode: "ACTIVE",
        currentAddress: "Tilakwadi, Belagavi",
        permanentAddress: null,
        presentHouse: null,
        presentStreet: null,
        presentArea: null,
        presentVillage: null,
        presentCity: "Belagavi",
        presentDistrict: "Belagavi",
        presentState: "Karnataka",
        presentPincode: "590006",
        presentCountry: "India",
        permanentHouse: null,
        permanentStreet: null,
        permanentArea: null,
        permanentVillage: null,
        permanentCity: null,
        permanentDistrict: null,
        permanentState: null,
        permanentPincode: null,
        permanentCountry: null,
        locationId: 1,
        departmentId: 1,
        sectionId: 10,
        designation: { name: "Sales Executive" },
        department: { name: "Apparel" },
        section: { id: 10, name: "Kids Wear" },
        subsection: { name: "Infants" },
        employmentType: { name: "Full Time" },
        location: { code: "BEL", name: "Belagavi" },
        status: { name: "Active" },
        qrTokens: [{ id: 101, token: "kids_ananya_token_1234567890123456", isActive: true }],
      },
      {
        id: 2,
        employeeCode: "BSC0002",
        fullName: "BHARATH M",
        fatherName: "MANJUNATH",
        guardianRelation: "FATHER",
        mobile: "9880000002",
        emergencyContactName: null,
        emergencyContactPhone: null,
        bloodGroup: null,
        dateOfBirth: null,
        joiningDate: null,
        photoPath: null, // Intentionally missing optional fields -> must STILL be included and flagged!
        statusCode: "ACTIVE",
        currentAddress: "",
        permanentAddress: null,
        presentHouse: null,
        presentStreet: null,
        presentArea: null,
        presentVillage: null,
        presentCity: null,
        presentDistrict: null,
        presentState: null,
        presentPincode: null,
        presentCountry: null,
        permanentHouse: null,
        permanentStreet: null,
        permanentArea: null,
        permanentVillage: null,
        permanentCity: null,
        permanentDistrict: null,
        permanentState: null,
        permanentPincode: null,
        permanentCountry: null,
        locationId: 2,
        departmentId: 1,
        sectionId: 10,
        designation: { name: "Floor Helper" },
        department: { name: "Apparel" },
        section: { id: 10, name: "Kids Wear" },
        subsection: null,
        employmentType: null,
        location: { code: "DAV", name: "Davanagere" },
        status: { name: "Active" },
        qrTokens: [{ id: 102, token: "kids_bharath_token_123456789012345", isActive: true }],
      },
      {
        id: 3,
        employeeCode: "BSC0003",
        fullName: "CHETHAN R",
        fatherName: "RAMESH",
        guardianRelation: "FATHER",
        mobile: "9880000003",
        emergencyContactName: "RAMESH",
        emergencyContactPhone: "9880000093",
        bloodGroup: "B+",
        dateOfBirth: new Date("1994-08-20"),
        joiningDate: new Date("2021-01-15"),
        photoPath: null,
        statusCode: "ACTIVE",
        currentAddress: "BH Road, Shivamogga",
        permanentAddress: null,
        presentHouse: null,
        presentStreet: null,
        presentArea: null,
        presentVillage: null,
        presentCity: "Shivamogga",
        presentDistrict: "Shivamogga",
        presentState: "Karnataka",
        presentPincode: "577201",
        presentCountry: "India",
        permanentHouse: null,
        permanentStreet: null,
        permanentArea: null,
        permanentVillage: null,
        permanentCity: null,
        permanentDistrict: null,
        permanentState: null,
        permanentPincode: null,
        permanentCountry: null,
        locationId: 3,
        departmentId: 1,
        sectionId: 11,
        designation: { name: "Senior Cashier" },
        department: { name: "Apparel" },
        section: { id: 11, name: "Menswear" },
        subsection: { name: "Formals" },
        employmentType: { name: "Full Time" },
        location: { code: "SHI", name: "Shivamogga" },
        status: { name: "Active" },
        qrTokens: [{ id: 103, token: "mens_chethan_token_123456789012345", isActive: true }],
      },
    ];

    const createQrTokenMock = vi.fn();

    vi.doMock("../lib/db", () => ({
      db: {
        employeeSection: {
          findMany: vi.fn(async () => sections),
          findUnique: vi.fn(async ({ where }: { where: { id: number } }) => sections.find((s) => s.id === where.id) ?? null),
        },
        employee: {
          findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
            function matchesWhere(e: (typeof employees)[number], w: Record<string, unknown> | undefined): boolean {
              if (!w) return true;
              if (Array.isArray(w.AND)) {
                if (!(w.AND as Record<string, unknown>[]).every((sub) => matchesWhere(e, sub))) return false;
              }
              if (typeof w.sectionId === "number" && e.sectionId !== w.sectionId) return false;
              if (typeof w.locationId === "number" && e.locationId !== w.locationId) return false;
              if (w.locationId && typeof w.locationId === "object" && "in" in (w.locationId as Record<string, unknown>)) {
                const allowed = (w.locationId as { in: number[] }).in;
                if (!allowed.includes(e.locationId)) return false;
              }
              return true;
            }
            return employees.filter((e) => matchesWhere(e, where));
          }),
        },
      },
    }));

    vi.doMock("../lib/settings", () => ({
      getSettings: vi.fn(async () => ({ companyName: "BSC Textiles" })),
    }));
    vi.doMock("../lib/audit", () => ({ writeAudit: vi.fn(async () => {}) }));
    vi.doMock("../lib/exports/xlsx", async () => {
      const actual = await vi.importActual<typeof import("../lib/exports/xlsx")>("../lib/exports/xlsx");
      const tinyPng = await sharp({
        create: { width: 40, height: 40, channels: 3, background: { r: 30, g: 64, b: 175 } },
      })
        .png()
        .toBuffer();
      return {
        ...actual,
        loadEmployeePhotos: vi.fn(async () => new Map([[1, new Uint8Array(tinyPng)]])),
      };
    });
    vi.doMock("../lib/qr", async () => {
      const actual = await vi.importActual<typeof import("../lib/qr")>("../lib/qr");
      return {
        ...actual,
        createQrToken: createQrTokenMock,
      };
    });

    return { createQrTokenMock };
  }

  it("lists dynamic database sections with location-scoped counts", async () => {
    setupMocks();
    const { listAvailableSections } = await import("../lib/id-card/section-export");

    const allSections = await listAvailableSections(makeAdminUser());
    expect(allSections.map((s) => s.name)).toEqual(["Home Furnishing", "Kids Wear", "Menswear", "Womenswear"]);
    expect(allSections.find((s) => s.name === "Kids Wear")?.employeeCount).toBe(2);
    expect(allSections.find((s) => s.name === "Menswear")?.employeeCount).toBe(1);

    // Location-scoped manager at BEL sees only BEL employee (BSC0001 in Kids Wear = 1)
    const belManager = makeAdminUser({
      roleCode: "STORE_MANAGER",
      locationId: 1,
      locationScoped: true,
      scopeLocationIds: [1],
      restricted: true,
    });
    const scopedSections = await listAvailableSections(belManager);
    expect(scopedSections.find((s) => s.name === "Kids Wear")?.employeeCount).toBe(1);
    expect(scopedSections.find((s) => s.name === "Menswear")?.employeeCount).toBe(0);
  });

  it("exports ONLY Kids Wear employees in Excel with embedded photo, scannable QR PNGs, and missing-field flags", async () => {
    const { createQrTokenMock } = setupMocks();
    const { buildSectionIdCardExport } = await import("../lib/id-card/section-export");

    const { response, sectionName, recordCount } = await buildSectionIdCardExport(makeAdminUser(), {
      sectionId: 10,
      format: "xlsx",
    });

    expect(sectionName).toBe("Kids Wear");
    expect(recordCount).toBe(2);
    expect(createQrTokenMock).not.toHaveBeenCalled(); // Existing permanent QRs reused!

    const buf = Buffer.from(await response.arrayBuffer());
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as never);
    expect(wb.worksheets).toHaveLength(2);

    const sheet = wb.worksheets[0];
    const codes: string[] = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber >= 4) codes.push(String(row.getCell(3).value));
    });
    expect(codes).toEqual(["BSC0001", "BSC0002"]); // Never contains BSC0003 (Menswear)!

    // Check Missing Information column on BSC0002 keeps employee and flags missing data
    expect(String(sheet.getRow(5).getCell(23).value)).toContain("Photograph");
    expect(String(sheet.getRow(5).getCell(23).value)).toContain("Blood Group");

    // Decode embedded scannable QR PNGs inside the Excel workbook!
    const qrMedia = wb.model.media.filter((m) => m.type === "image" && m.extension === "png");
    expect(qrMedia.length).toBeGreaterThanOrEqual(2);
    const decodedTexts = await Promise.all(qrMedia.map((m) => decodeQrPng(new Uint8Array(m.buffer as ArrayBuffer)).catch(() => "")));
    expect(decodedTexts.some((t) => t.endsWith("/employee/profile/kids_ananya_token_1234567890123456"))).toBe(true);
    expect(decodedTexts.some((t) => t.endsWith("/employee/profile/kids_bharath_token_123456789012345"))).toBe(true);
  });

  it("exports ONLY Menswear employees in CSV with full ID card fields & scannable QR payloads", async () => {
    setupMocks();
    const { buildSectionIdCardExport } = await import("../lib/id-card/section-export");

    const { response, sectionName, recordCount } = await buildSectionIdCardExport(makeAdminUser(), {
      sectionId: 11,
      format: "csv",
    });

    expect(sectionName).toBe("Menswear");
    expect(recordCount).toBe(1);

    const csvText = await response.text();
    expect(csvText).toContain("BSC0003");
    expect(csvText).toContain("CHETHAN R");
    expect(csvText).toContain("Menswear");
    expect(csvText).toContain("mens_chethan_token_123456789012345");
    expect(csvText).toContain("/employee/profile/mens_chethan_token_123456789012345");
    expect(csvText).not.toContain("BSC0001");
    expect(csvText).not.toContain("BSC0002");
  });

  it("rejects empty sections with 404 and unauthorized roles with 403", async () => {
    setupMocks();
    const { buildSectionIdCardExport } = await import("../lib/id-card/section-export");

    await expect(
      buildSectionIdCardExport(makeAdminUser(), { sectionId: 13, format: "xlsx" }),
    ).rejects.toMatchObject({ status: 404 });

    const ordinaryEmployee = makeAdminUser({
      roleCode: "EMPLOYEE",
      permissions: ["employee.self_service"],
    });
    await expect(
      buildSectionIdCardExport(ordinaryEmployee, { sectionId: 10, format: "csv" }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
