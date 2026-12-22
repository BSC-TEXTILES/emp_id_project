import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from "@zxing/library";
import type { SessionUser } from "../lib/auth";

function makeAdmin(overrides: Partial<SessionUser> = {}): SessionUser {
  return {
    id: 1,
    name: "Super Admin",
    email: "admin@bsctextiles.com",
    roleId: 1,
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
      "qr.view",
      "qr.manage",
      "qr.print",
      "exports.view",
      "employees.view",
      "employees.section.qr.view",
      "employees.section.photo.view",
      "employees.section.contact.view",
      "employees.section.address.view",
      "employees.section.personal.view",
      "employees.section.employment.view",
      "employees.section.department.view",
    ],
    sessionId: "sess-mig-1",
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
  return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(source))).getText();
}

describe("ID Card v2 Design & Unified QR Migration", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  function setupHarness() {
    let nextTokenId = 100;
    const locations = [
      { id: 1, code: "BEL", name: "Belagavi", address: "Tilakwadi, Belagavi", pincode: "590006", phone: "+91 90000 11111" },
      { id: 2, code: "DAV", name: "Davangere", address: "MCC B Block, Davangere", pincode: "577004", phone: "+91 90000 22222" },
      { id: 3, code: "SHI", name: "Shivamogga", address: "BH Road, Shivamogga", pincode: "577201", phone: "+91 90000 33333" },
    ];
    const employees = [
      {
        id: 11,
        employeeCode: "BSC-BEL-001",
        fullName: "Asha Patil",
        fatherName: "Suresh Patil",
        guardianRelation: "FATHER",
        mobile: "9880001001",
        bloodGroup: "O+",
        emergencyContactPhone: "9880001991",
        joiningDate: new Date("2021-01-10"),
        photoPath: "photos/11.jpg",
        statusCode: "ACTIVE",
        locationId: 1,
        departmentId: 1,
        sectionId: 10,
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
        designation: { name: "Senior Sales" },
        department: { name: "Apparel" },
        section: { id: 10, name: "Kids Wear" },
        employmentType: { name: "Full Time" },
        location: locations[0],
        status: { name: "Active" },
      },
      {
        id: 12,
        employeeCode: "BSC-DAV-002",
        fullName: "Kiran Rao",
        fatherName: "Mohan Rao",
        guardianRelation: "FATHER",
        mobile: "9880001002",
        bloodGroup: "A+",
        emergencyContactPhone: "9880001992",
        joiningDate: new Date("2022-05-15"),
        photoPath: "photos/12.jpg",
        statusCode: "ACTIVE",
        locationId: 2,
        departmentId: 1,
        sectionId: 11,
        currentAddress: "MCC B Block, Davangere",
        permanentAddress: null,
        presentHouse: null,
        presentStreet: null,
        presentArea: null,
        presentVillage: null,
        presentCity: "Davangere",
        presentDistrict: "Davangere",
        presentState: "Karnataka",
        presentPincode: "577004",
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
        designation: { name: "Floor Lead" },
        department: { name: "Apparel" },
        section: { id: 11, name: "Menswear" },
        employmentType: { name: "Full Time" },
        location: locations[1],
        status: { name: "Active" },
      },
      {
        id: 13,
        employeeCode: "BSC-SHI-003",
        fullName: "Meena Shetty",
        fatherName: "Ramesh Shetty",
        guardianRelation: "HUSBAND",
        mobile: "9880001003",
        bloodGroup: "B+",
        emergencyContactPhone: "9880001993",
        joiningDate: new Date("2023-08-01"),
        photoPath: null,
        statusCode: "ACTIVE",
        locationId: 3,
        departmentId: 1,
        sectionId: 12,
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
        designation: { name: "Cashier" },
        department: { name: "Billing" },
        section: { id: 12, name: "Womenswear" },
        employmentType: { name: "Full Time" },
        location: locations[2],
        status: { name: "Active" },
      },
    ];

    // Pre-existing tokens: emp 11 has 1 legacy token, emp 12 has 2 duplicate legacy tokens, emp 13 has no token.
    const qrTokens: Array<{
      id: number;
      employeeId: number;
      token: string;
      isActive: boolean;
      cardDesignVersion: string;
      createdById: number | null;
      revokedAt: Date | null;
      revokedById: number | null;
      revokeReason: string | null;
      replacedByTokenId: number | null;
      migrationBatchId: string | null;
      lastScannedAt: Date | null;
      scanCount: number;
      createdAt: Date;
    }> = [
      {
        id: 1,
        employeeId: 11,
        token: "legacy_token_bel_001_aaaaaaaaaa",
        isActive: true,
        cardDesignVersion: "v1-legacy",
        createdById: 1,
        revokedAt: null,
        revokedById: null,
        revokeReason: null,
        replacedByTokenId: null,
        migrationBatchId: null,
        lastScannedAt: new Date("2025-12-01"),
        scanCount: 5,
        createdAt: new Date("2025-01-01"),
      },
      {
        id: 2,
        employeeId: 12,
        token: "legacy_token_dav_002_older_aaaa",
        isActive: true,
        cardDesignVersion: "v1-legacy",
        createdById: 1,
        revokedAt: null,
        revokedById: null,
        revokeReason: null,
        replacedByTokenId: null,
        migrationBatchId: null,
        lastScannedAt: null,
        scanCount: 1,
        createdAt: new Date("2025-01-01"),
      },
      {
        id: 3,
        employeeId: 12,
        token: "legacy_token_dav_002_newer_bbbb",
        isActive: true,
        cardDesignVersion: "v1-legacy",
        createdById: 1,
        revokedAt: null,
        revokedById: null,
        revokeReason: null,
        replacedByTokenId: null,
        migrationBatchId: null,
        lastScannedAt: null,
        scanCount: 2,
        createdAt: new Date("2025-02-01"),
      },
    ];

    const settingsStore = new Map<string, string>();
    const activityLogs: Array<{ employeeId: number; action: string; details: string }> = [];
    const auditLogs: Array<{ action: string; details: string }> = [];
    const auditEvents: Array<{ eventType: string; employeeId?: number | null }> = [];

    function matchesWhere(row: Record<string, any>, where: Record<string, any> | undefined): boolean {
      if (!where || Object.keys(where).length === 0) return true;
      for (const [k, v] of Object.entries(where)) {
        if (v === undefined) continue;
        if (k === "AND") {
          const list = Array.isArray(v) ? v : [v];
          if (!list.every((sub) => matchesWhere(row, sub))) return false;
          continue;
        }
        if (k === "id" && v && typeof v === "object" && "in" in v) {
          if (!(v.in as number[]).includes(row.id)) return false;
          continue;
        }
        if (k === "employee" && v && typeof v === "object") {
          const emp = employees.find((e) => e.id === row.employeeId);
          if (!emp || !matchesWhere(emp, v)) return false;
          continue;
        }
        if (v && typeof v === "object" && "in" in v) {
          if (!(v.in as unknown[]).includes(row[k])) return false;
          continue;
        }
        if (row[k] !== v) return false;
      }
      return true;
    }

    const txClient: any = {
      employeeQrToken: {
        findMany: vi.fn(async ({ where }: { where?: Record<string, any> } = {}) =>
          qrTokens.filter((t) => matchesWhere(t, where)),
        ),
        findFirst: vi.fn(async ({ where }: { where?: Record<string, any> } = {}) => {
          const matched = qrTokens.filter((t) => matchesWhere(t, where));
          return matched[matched.length - 1] ?? null;
        }),
        findUnique: vi.fn(async ({ where }: { where: { token?: string; id?: number } }) => {
          const tok = qrTokens.find((t) => (where.token ? t.token === where.token : t.id === where.id));
          if (!tok) return null;
          const emp = employees.find((e) => e.id === tok.employeeId) ?? null;
          return { ...tok, employee: emp ? { ...emp, subsection: null, user: null } : null };
        }),
        count: vi.fn(async ({ where }: { where?: Record<string, any> } = {}) =>
          qrTokens.filter((t) => matchesWhere(t, where)).length,
        ),
        updateMany: vi.fn(async ({ where, data }: { where: Record<string, any>; data: Record<string, any> }) => {
          let count = 0;
          for (const t of qrTokens) {
            if (matchesWhere(t, where)) {
              Object.assign(t, data);
              count++;
            }
          }
          return { count };
        }),
        update: vi.fn(async ({ where, data }: { where: { id: number }; data: Record<string, any> }) => {
          const t = qrTokens.find((x) => x.id === where.id);
          if (t) Object.assign(t, data);
          return t;
        }),
        create: vi.fn(async ({ data }: { data: Record<string, any> }) => {
          const row = {
            id: nextTokenId++,
            employeeId: data.employeeId,
            token: data.token,
            isActive: data.isActive ?? true,
            cardDesignVersion: data.cardDesignVersion ?? "v2-bsc-2026",
            createdById: data.createdById ?? null,
            revokedAt: null,
            revokedById: null,
            revokeReason: null,
            replacedByTokenId: null,
            migrationBatchId: data.migrationBatchId ?? null,
            lastScannedAt: null,
            scanCount: 0,
            createdAt: new Date(),
          };
          qrTokens.push(row);
          return row;
        }),
      },
      employeeActivityLog: {
        create: vi.fn(async ({ data }: { data: { employeeId: number; action: string; details: string } }) => {
          activityLogs.push(data);
          return data;
        }),
      },
      employee: {
        findMany: vi.fn(async ({ where }: { where?: Record<string, any> } = {}) =>
          employees
            .filter((e) => matchesWhere(e, where))
            .map((e) => ({
              ...e,
              qrTokens: qrTokens
                .filter((t) => t.employeeId === e.id && t.isActive)
                .sort((a, b) => b.id - a.id),
            })),
        ),
        findUnique: vi.fn(async ({ where }: { where: { id: number } }) => {
          const e = employees.find((x) => x.id === where.id);
          if (!e) return null;
          return {
            ...e,
            qrTokens: qrTokens.filter((t) => t.employeeId === e.id && t.isActive).sort((a, b) => b.id - a.id),
          };
        }),
      },
      location: {
        findMany: vi.fn(async () => locations),
      },
      systemSetting: {
        findMany: vi.fn(async () => []),
        findUnique: vi.fn(async ({ where }: { where: { key: string } }) => {
          const val = settingsStore.get(where.key);
          return val !== undefined ? { value: val } : null;
        }),
        upsert: vi.fn(async ({ where, create, update }: { where: { key: string }; create: { value: string }; update: { value: string } }) => {
          const val = settingsStore.has(where.key) ? update.value : create.value;
          settingsStore.set(where.key, val);
          return { key: where.key, value: val };
        }),
      },
      companySocialLink: {
        findMany: vi.fn(async () => []),
      },
    };
    txClient.$transaction = vi.fn(async (fn: (tx: typeof txClient) => Promise<unknown>) => fn(txClient));
    txClient.$executeRawUnsafe = vi.fn(async () => ({}));

    vi.doMock("../lib/db", () => ({
      db: txClient,
      ensureDbSynced: vi.fn(async () => undefined),
    }));
    vi.doMock("../lib/audit", () => ({
      writeAudit: vi.fn(async (entry: { action: string; details: string }) => {
        auditLogs.push(entry);
      }),
      logActivity: vi.fn(async () => undefined),
    }));
    vi.doMock("../lib/audit-trail/ledger", () => ({
      recordAuditEvent: vi.fn(async (entry: { eventType: string; employeeId?: number | null }) => {
        auditEvents.push(entry);
      }),
    }));
    vi.doMock("../lib/realtime", () => ({ broadcast: vi.fn() }));
    vi.doMock("../lib/settings", () => ({
      getSettings: vi.fn(async () => ({
        companyName: "BSC Textiles",
        companyPhone: "+91 90715 55508",
        companyEmail: "hr@bsctextiles.com",
        companyAddress: "Davangere",
      })),
    }));
    vi.doMock("../lib/brand-server", () => ({
      loadLogoPng: vi.fn(async () => fs.readFileSync(path.resolve(__dirname, "../../frontend/public/brand/bsc-logo.png"))),
    }));

    const samplePhotoPromise = sharp({ create: { width: 120, height: 140, channels: 3, background: "#2563eb" } })
      .jpeg()
      .toBuffer();
    vi.doMock("../lib/id-card/photo", () => ({
      readEmployeePhoto: vi.fn(async (empId: number) => (empId === 13 ? null : await samplePhotoPromise)),
    }));
    vi.doMock("../lib/exports/xlsx", async () => {
      const actual = await vi.importActual<typeof import("../lib/exports/xlsx")>("../lib/exports/xlsx");
      return {
        ...actual,
        loadEmployeePhotos: vi.fn(async (ids: number[]) => {
          const buf = new Uint8Array(await samplePhotoPromise);
          return new Map(ids.filter((id) => id !== 13).map((id) => [id, buf]));
        }),
      };
    });

    return { employees, qrTokens, activityLogs, auditLogs, auditEvents, locations };
  }

  it("migrates all BEL/DAV/SHI employees to v2 cards & unique QRs, invalidates old QRs, prevents reactivation, and logs audits", async () => {
    const { employees, qrTokens, activityLogs, auditLogs, auditEvents } = setupHarness();
    const { getIdCardMigrationStatus, migrateExistingIdCardsAndQrCodes } = await import("../lib/id-card/migration");
    const { reactivateQr } = await import("../lib/id-card/tokens");
    const { resolveQrLanding } = await import("../lib/id-card/public-profile");
    const { renderEmployeeCardPdf } = await import("../lib/id-card/data");
    const { renderCardSvg } = await import("../lib/id-card/render-svg");
    const { buildBack } = await import("../lib/id-card/artwork");
    const { getIdCardConfig } = await import("../lib/id-card/config");

    const admin = makeAdmin();

    // Before migration: 0 migrated, 2 legacy QR (including duplicate active on emp 12), 1 missing QR
    const before = await getIdCardMigrationStatus(admin);
    expect(before.totalEmployees).toBe(3);
    expect(before.migratedCount).toBe(0);
    expect(before.legacyQrCount).toBe(2);
    expect(before.missingQrCount).toBe(1);
    expect(before.duplicateActiveCount).toBe(1);
    expect(before.isComplete).toBe(false);
    expect(before.locations.map((l) => l.code)).toEqual(["BEL", "DAV", "SHI"]);

    // Execute migration
    const result = await migrateExistingIdCardsAndQrCodes({
      actor: { id: admin.id, name: admin.name, roleCode: admin.roleCode, sessionId: admin.sessionId },
      scopeUser: admin,
      mode: "migrate_legacy_or_missing",
      trigger: "TEST_MIGRATION",
    });

    expect(result.migratedCount).toBe(3);
    expect(result.rotatedOldQrCount).toBe(2);
    expect(result.issuedNewQrCount).toBe(1);
    expect(result.oldTokensRevokedCount).toBe(3); // emp 11 had 1 + emp 12 had 2 duplicate legacy tokens
    expect(result.verifiedCardsCount).toBe(3);
    expect(result.errorCount).toBe(0);
    expect(result.statusAfter.isComplete).toBe(true);
    expect(result.statusAfter.migratedCount).toBe(3);
    expect(result.statusAfter.duplicateActiveCount).toBe(0);

    // Every employee data field stayed untouched
    expect(employees.map((e) => e.employeeCode)).toEqual(["BSC-BEL-001", "BSC-DAV-002", "BSC-SHI-003"]);
    expect(employees[0].fullName).toBe("Asha Patil");

    // Old QR codes are deactivated & linked to replacement tokens, and CANNOT be reactivated
    const oldTokens = qrTokens.filter((t) => [1, 2, 3].includes(t.id));
    expect(oldTokens.every((t) => !t.isActive && t.revokeReason === "MIGRATED_NEW_ID_CARD" && t.replacedByTokenId !== null)).toBe(true);
    await expect(resolveQrLanding("legacy_token_bel_001_aaaaaaaaaa", { countScan: false })).resolves.toEqual({ state: "invalid" });
    await expect(reactivateQr(11)).rejects.toThrow(/already has an active QR code/i);

    // Strictly ONE active v2 token per employee, all unique and distinct from legacy tokens
    const activeTokens = qrTokens.filter((t) => t.isActive);
    expect(activeTokens).toHaveLength(3);
    expect(new Set(activeTokens.map((t) => t.token)).size).toBe(3);
    expect(activeTokens.every((t) => t.cardDesignVersion === "v2-bsc-2026" && t.migrationBatchId === result.batchId)).toBe(true);

    // Verify new QR decodes from the v2 card artwork and passes public QR landing check
    const config = await getIdCardConfig();
    for (const emp of employees) {
      const active = activeTokens.find((t) => t.employeeId === emp.id)!;
      await expect(resolveQrLanding(active.token, { countScan: false })).resolves.toMatchObject({ state: "active" });

      const pdfBytes = await renderEmployeeCardPdf(emp.id, { layout: "press", sides: "both" });
      expect(pdfBytes).not.toBeNull();
      const doc = await PDFDocument.load(pdfBytes!);
      expect(doc.getPageCount()).toBe(2);

      const svg = renderCardSvg(
        buildBack({
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          designation: emp.designation.name,
          bloodGroup: emp.bloodGroup ?? "",
          emergencyPhone: emp.emergencyContactPhone ?? "",
          profileUrl: `http://localhost:3000/employee/profile/${active.token}`,
          hasPhoto: Boolean(emp.photoPath),
          returnAddress: { name: config.card.returnName, lines: ["Davangere"], phone: config.card.returnPhone },
          website: "www.houseofbsc.com",
        }),
        {},
        { mode: "finished" },
      );
      const { data, info } = await sharp(Buffer.from(svg), { density: 360 })
        .flatten({ background: "#ffffff" })
        .raw()
        .toBuffer({ resolveWithObject: true });
      const lum = new Uint8ClampedArray(info.width * info.height);
      for (let i = 0; i < lum.length; i++) {
        const o = i * info.channels;
        lum[i] = (data[o] * 299 + data[o + 1] * 587 + data[o + 2] * 114) / 1000;
      }
      const decodedUrl = new QRCodeReader()
        .decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(lum, info.width, info.height))))
        .getText();
      expect(decodedUrl).toBe(`http://localhost:3000/employee/profile/${active.token}`);
    }

    // Re-running in migrate_legacy_or_missing mode is idempotent (0 changes)
    const rerun = await migrateExistingIdCardsAndQrCodes({
      actor: { id: admin.id, name: admin.name },
      scopeUser: admin,
      mode: "migrate_legacy_or_missing",
    });
    expect(rerun.migratedCount).toBe(0);
    expect(rerun.alreadyMigratedCount).toBe(3);

    // Audit trail entries recorded
    expect(activityLogs.length).toBeGreaterThanOrEqual(3);
    expect(auditLogs.some((l) => l.action === "ID_CARD_BULK_MIGRATION")).toBe(true);
    expect(auditEvents.some((e) => e.eventType === "ID_CARD_MIGRATION_COMPLETED")).toBe(true);

    // Even if an employee has no active token, a legacy/replaced token cannot be reactivated
    employees.push({ ...employees[0], id: 14, employeeCode: "BSC-BEL-004" });
    qrTokens.push({
      id: 99,
      employeeId: 14,
      token: "legacy_revoked_only_token_123456",
      isActive: false,
      cardDesignVersion: "v1-legacy",
      createdById: 1,
      revokedAt: new Date("2026-01-01"),
      revokedById: 1,
      revokeReason: "MIGRATED_NEW_ID_CARD",
      replacedByTokenId: null,
      migrationBatchId: "OLD-BATCH",
      lastScannedAt: null,
      scanCount: 0,
      createdAt: new Date("2025-01-01"),
    });
    await expect(reactivateQr(14)).rejects.toThrow(/Legacy or replaced QR codes cannot be reactivated/i);
  });

  it("includes migrated v2 QR codes in both Excel and CSV ID card exports", async () => {
    setupHarness();
    const admin = makeAdmin();
    vi.doMock("../lib/http", async () => {
      const actual = await vi.importActual<typeof import("../lib/http")>("../lib/http");
      return {
        ...actual,
        requireApiUser: vi.fn(async () => admin),
      };
    });

    const { migrateExistingIdCardsAndQrCodes } = await import("../lib/id-card/migration");
    const mig = await migrateExistingIdCardsAndQrCodes({
      actor: { id: admin.id, name: admin.name, roleCode: admin.roleCode },
      scopeUser: admin,
    });
    const migratedUrls = new Map(mig.sampleVerified.map((s) => [s.employeeCode, s.newQrUrl]));

    const { GET } = await import("../routes/id-cards/export");

    // 1. Excel export embeds new scannable QR PNGs + v2 design metadata
    const xlsxRes = await GET(new NextRequest("http://localhost:3000/api/id-cards/export?format=xlsx"), { params: Promise.resolve({}) });
    expect(xlsxRes.status).toBe(200);
    const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf as any);
    const sheet = wb.getWorksheet("ID Card Records");
    expect(sheet).toBeDefined();

    const images = sheet!.getImages();
    expect(images.length).toBeGreaterThanOrEqual(5); // 2 photos + 3 QR images
    const decodedQrUrls: string[] = [];
    for (const imgRef of images) {
      const img = wb.getImage(Number(imgRef.imageId));
      if (img?.extension === "png" && img.buffer) {
        decodedQrUrls.push(await decodeQrPng(new Uint8Array(img.buffer as ArrayBuffer)));
      }
    }
    expect(decodedQrUrls).toEqual(
      expect.arrayContaining([
        migratedUrls.get("BSC-BEL-001"),
        migratedUrls.get("BSC-DAV-002"),
        migratedUrls.get("BSC-SHI-003"),
      ]),
    );

    // 2. CSV export contains new QR URLs and BSC Approved v2 design marker (no legacy token)
    const csvRes = await GET(new NextRequest("http://localhost:3000/api/id-cards/export?format=csv"), { params: Promise.resolve({}) });
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain("BSC Approved v2");
    expect(csvText).toContain("Emergency Contact");
    expect(csvText).toContain("9880001991");
    for (const url of migratedUrls.values()) {
      expect(csvText).toContain(url);
    }
    expect(csvText).not.toContain("legacy_token_bel_001");
  });

  it("rejects v1-legacy tokens even if marked active and allows employees to download their own v2 ID card PDF", async () => {
    const { qrTokens } = setupHarness();
    const { resolveQrLanding } = await import("../lib/id-card/public-profile");
    const { resolveQrToken } = await import("../lib/qr");
    const { migrateExistingIdCardsAndQrCodes } = await import("../lib/id-card/migration");

    // Unmigrated v1-legacy token must be rejected everywhere
    await expect(resolveQrLanding("legacy_token_bel_001_aaaaaaaaaa", { countScan: false })).resolves.toEqual({ state: "invalid" });
    await expect(resolveQrToken("legacy_token_bel_001_aaaaaaaaaa")).rejects.toThrow(/invalid or has been revoked/i);

    // Migrate employee records to v2
    const admin = makeAdmin();
    await migrateExistingIdCardsAndQrCodes({
      actor: { id: admin.id, name: admin.name, roleCode: admin.roleCode },
      scopeUser: admin,
    });
    expect(qrTokens.some((t) => t.employeeId === 11 && t.isActive && t.cardDesignVersion === "v2-bsc-2026")).toBe(true);

    // Employee self-service user can download their own new v2 ID card PDF, but not someone else's
    const selfEmployeeUser = makeAdmin({
      id: 99,
      roleCode: "EMPLOYEE",
      roleName: "Employee",
      employeeId: 11,
      permissions: ["employee.self_service"],
    });
    vi.doMock("../lib/http", async () => {
      const actual = await vi.importActual<typeof import("../lib/http")>("../lib/http");
      return { ...actual, requireApiUser: vi.fn(async () => selfEmployeeUser) };
    });

    const { GET: getQrCard } = await import("../routes/employees/id/qr-card");
    const ownCardRes = await getQrCard(
      new NextRequest("http://localhost:3000/api/employees/11/qr-card?side=both&layout=card&download=1"),
      { params: Promise.resolve({ id: "11" }) },
    );
    expect(ownCardRes.status).toBe(200);
    expect(ownCardRes.headers.get("content-type")).toBe("application/pdf");
    const ownPdfDoc = await PDFDocument.load(new Uint8Array(await ownCardRes.arrayBuffer()));
    expect(ownPdfDoc.getPageCount()).toBe(2);

    const otherCardRes = await getQrCard(
      new NextRequest("http://localhost:3000/api/employees/12/qr-card?side=both&layout=card&download=1"),
      { params: Promise.resolve({ id: "12" }) },
    );
    expect(otherCardRes.status).toBe(403);
  });
});
