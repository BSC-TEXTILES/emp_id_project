import { describe, expect, it, vi } from "vitest";

// Pure tests: importing the audit modules must not start the startup schema sync
// (backend/lib/db.ts runs it on import against DB_NAME from .env).
vi.hoisted(() => {
  process.env.SKIP_DB_SETUP = "true";
});
import { canonicalJson, GENESIS_HASH, hashEvent, type HashedFields } from "../lib/audit-trail/hash";
import { checkRows, type ChainRow } from "../lib/audit-trail/integrity";
import { parseUserAgent } from "../lib/audit-trail/user-agent";
import { sanitizeSnapshot } from "../lib/audit-trail/ledger";
import { buildLifecycle, type LifecycleEvent } from "../lib/audit-trail/lifecycle";
import { describeEventType, formatIst } from "../lib/audit-trail/catalog";
import { filterSql, istDayStartUtc, istInstantRange, ledgerScope, maskIp, startOfTodayIstUtc } from "../lib/audit-trail/queries";
import { buildContext } from "../lib/audit-trail/context";

const base: HashedFields = {
  eventUid: "00000000-0000-4000-8000-000000000001",
  transactionId: "TX-TEST-0001",
  occurredAt: new Date("2026-12-11T03:45:21.482Z"),
  category: "REGISTRATION",
  eventType: "REGISTRATION_SUBMITTED",
  description: "Registration REG-1 submitted",
  result: "SUCCESS",
  actorUserId: 1,
  actorName: "Admin",
  actorRole: "SUPER_ADMIN",
  employeeId: null,
  employeeCode: null,
  registrationId: 7,
  locationId: 2,
  entity: "employee_registration",
  entityId: "7",
  ip: "10.0.0.5",
  previousData: null,
  updatedData: { b: 2, a: 1 },
  remarks: null,
};

describe("audit hash chain", () => {
  it("canonical JSON ignores key order", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(canonicalJson({ a: { c: 3, d: 2 }, b: 1 }));
  });

  it("hash is stable across JSON round-trips and numeric strings from MySQL", () => {
    const h1 = hashEvent(GENESIS_HASH, base);
    const roundTrip = { ...base, updatedData: JSON.stringify({ a: 1, b: 2 }), occurredAt: "2026-12-11T03:45:21.482Z", actorUserId: "1" as unknown as number };
    expect(hashEvent(GENESIS_HASH, roundTrip)).toBe(h1);
  });

  it("any content change alters the hash", () => {
    const h1 = hashEvent(GENESIS_HASH, base);
    expect(hashEvent(GENESIS_HASH, { ...base, actorName: "Someone else" })).not.toBe(h1);
    expect(hashEvent(GENESIS_HASH, { ...base, occurredAt: new Date("2026-12-11T03:45:21.483Z") })).not.toBe(h1);
    expect(hashEvent(GENESIS_HASH, { ...base, updatedData: { a: 1, b: 3 } })).not.toBe(h1);
  });

  function chain(n: number): ChainRow[] {
    const rows: ChainRow[] = [];
    let prev = GENESIS_HASH;
    for (let i = 1; i <= n; i++) {
      const f = { ...base, eventUid: `uid-${i}`, description: `event ${i}` };
      const hash = hashEvent(prev, f);
      rows.push({ ...(f as unknown as ChainRow), id: i, prevHash: prev, hash, occurredAt: f.occurredAt as Date });
      prev = hash;
    }
    return rows;
  }

  it("verifies an intact chain", () => {
    const rows = chain(5);
    const r = checkRows(rows, GENESIS_HASH);
    expect(r.problems).toEqual([]);
    expect(r.lastHash).toBe(rows[4].hash);
  });

  it("detects an edited record", () => {
    const rows = chain(5);
    rows[2] = { ...rows[2], description: "tampered" };
    const r = checkRows(rows, GENESIS_HASH);
    expect(r.problems.map((p) => p.eventId)).toEqual([3]);
    expect(r.problems[0].issue).toMatch(/modified/);
  });

  it("detects a deleted record", () => {
    const rows = chain(5);
    rows.splice(1, 1);
    const r = checkRows(rows, GENESIS_HASH);
    expect(r.problems.map((p) => p.eventId)).toEqual([3]);
    expect(r.problems[0].issue).toMatch(/link broken/);
  });
});

describe("snapshot sanitising", () => {
  it("never stores credentials and masks identity numbers", () => {
    const out = sanitizeSnapshot({
      password: "hunter2",
      newPassword: "x",
      accessToken: "abc",
      aadhaarEnc: "enc",
      panNumber: "ABCDE1234F",
      accountNumber: "123456789012",
      nested: { refreshToken: "zzz", note: "Aadhaar 1234 5678 9012 PAN ABCDE1234F" },
      name: "XYZ",
    }) as Record<string, unknown>;
    expect(out.password).toBe("***REDACTED***");
    expect(out.newPassword).toBe("***REDACTED***");
    expect(out.accessToken).toBe("***REDACTED***");
    expect(out.aadhaarEnc).toBe("***REDACTED***");
    expect(out.panNumber).toBe("***REDACTED***");
    expect(out.accountNumber).toBe("***REDACTED***");
    expect((out.nested as Record<string, unknown>).refreshToken).toBe("***REDACTED***");
    expect((out.nested as Record<string, unknown>).note).toBe("Aadhaar XXXX-XXXX-9012 PAN ABXXXXX4F");
    expect(out.name).toBe("XYZ");
  });
});

describe("user agent and context", () => {
  it("classifies common browsers and devices", () => {
    expect(parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")).toEqual({
      browser: "Chrome 131",
      os: "Windows",
      deviceType: "Desktop",
    });
    const android = parseUserAgent("Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36");
    expect(android.deviceType).toBe("Mobile");
    expect(android.os).toBe("Android 14");
    expect(parseUserAgent("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Safari/604.1").deviceType).toBe("Tablet");
    expect(parseUserAgent(null)).toEqual({ browser: null, os: null, deviceType: null });
  });

  it("accepts only safe client transaction IDs", () => {
    expect(buildContext({ transactionId: "REG-ABC123-FF00" }).transactionId).toBe("REG-ABC123-FF00");
    expect(buildContext({ transactionId: "x'; DROP TABLE--" }).transactionId).toMatch(/^TX-/);
    expect(buildContext({ ip: "unknown" }).ip).toBeNull();
  });
});

describe("IST date handling", () => {
  it("converts IST calendar days and instants to UTC", () => {
    expect(istDayStartUtc("2026-12-11")!.toISOString()).toBe("2026-12-10T18:30:00.000Z");
    const [s, e] = istInstantRange("2026-12-11T09:15:21")!;
    expect(s.toISOString()).toBe("2026-12-11T03:45:21.000Z");
    expect(e.getTime() - s.getTime()).toBe(1000);
    const [s2, e2] = istInstantRange("2026-12-11T09:15")!;
    expect(s2.toISOString()).toBe("2026-12-11T03:45:00.000Z");
    expect(e2.getTime() - s2.getTime()).toBe(60_000);
    expect(istInstantRange("bad")).toBeNull();
    expect(startOfTodayIstUtc(new Date("2026-12-11T20:00:00Z")).toISOString()).toBe("2026-12-11T18:30:00.000Z");
  });

  it("formats with seconds (and milliseconds) in IST", () => {
    expect(formatIst(new Date("2026-12-11T03:45:21.482Z"))).toBe("11-12-2026 09:15:21 IST");
    expect(formatIst(new Date("2026-12-11T03:45:21.482Z"), true)).toBe("11-12-2026 09:15:21.482 IST");
  });
});

describe("access scope for audit queries", () => {
  const viewer = {
    id: 9,
    roleCode: "LOCATION_MANAGER",
    permissions: ["audit_trail.view"],
    employeeId: null,
    dataScope: "ALL" as const,
    scopeLocationIds: [3],
    scopeDepartmentIds: [],
    scopeEmployeeIds: [],
    restricted: true,
    locationScoped: true,
  };

  it("unrestricted viewers see everything", () => {
    expect(ledgerScope({ ...viewer, roleCode: "SUPER_ADMIN" }).clause).toBe("1=1");
    expect(ledgerScope({ ...viewer, restricted: false, scopeLocationIds: [] }).clause).toBe("1=1");
  });

  it("location-scoped viewers are limited to their locations and their own actions", () => {
    const s = ledgerScope(viewer);
    expect(s.clause).toContain("e.locationId IN (?)");
    expect(s.clause).toContain("a.locationId IN (?)");
    expect(s.clause).toContain("a.actorUserId = ?");
    expect(s.params).toEqual([3, 3, 9]);
  });

  it("OWN scope sees only its employee and its own actions", () => {
    const s = ledgerScope({ ...viewer, scopeLocationIds: [], dataScope: "OWN", employeeId: 44 });
    expect(s.clause).toContain("e.id = ?");
    expect(s.clause).not.toContain("a.employeeId IS NULL");
    expect(s.params).toEqual([44, 9]);
  });

  it("filters are parameterised (no SQL built from input)", () => {
    const f = filterSql({ employeeName: "x' OR 1=1 --", ip: "10.0.%", transactionId: "TX-1" });
    expect(f.clause).not.toContain("OR 1=1");
    expect(f.params).toContain("%x' OR 1=1 --%");
    expect(f.params).toContain("%10.0.\\%%");
  });

  it("masks the last part of IP addresses", () => {
    expect(maskIp("192.168.1.45")).toBe("192.168.1.xxx");
  });
});

describe("lifecycle diagram", () => {
  let id = 0;
  const ev = (eventType: string, at: string, extra: Partial<LifecycleEvent> = {}): LifecycleEvent => {
    const d = describeEventType(eventType) as { step?: string; stepStatus?: string };
    return {
      id: ++id,
      eventType,
      step: (d.step ?? null) as LifecycleEvent["step"],
      stepStatus: (d.stepStatus ?? null) as LifecycleEvent["stepStatus"],
      occurredAt: new Date(at),
      actorName: "HR User",
      actorRole: "HR_ADMIN",
      description: eventType,
      remarks: null,
      result: "SUCCESS",
      transactionId: "TX-1",
      ...extra,
    };
  };
  const status = (d: ReturnType<typeof buildLifecycle>, key: string) => d.nodes.find((n) => n.key === key)?.status;

  it("a fresh submission is waiting for HR", () => {
    const d = buildLifecycle([ev("REGISTRATION_FORM_OPENED", "2026-12-11T03:45:00Z"), ev("REGISTRATION_SUBMITTED", "2026-12-11T03:48:00Z")]);
    expect(status(d, "REGISTRATION_INITIATED")).toBe("DONE");
    expect(status(d, "DETAILS_SUBMITTED")).toBe("DONE");
    expect(d.currentStep).toBe("HR_VERIFICATION");
    expect(d.overallStatus).toBe("IN_PROGRESS");
    expect(d.nodes.some((n) => n.key === "CORRECTION_REQUIRED")).toBe(false);
  });

  it("an open correction is the current, amber step; resubmission resolves it", () => {
    const opened = buildLifecycle([
      ev("REGISTRATION_SUBMITTED", "2026-12-11T03:48:00Z"),
      ev("REGISTRATION_VIEWED", "2026-12-11T04:35:00Z"),
      ev("REGISTRATION_CORRECTION", "2026-12-11T04:36:00Z", { remarks: "Fix father name" }),
    ]);
    expect(opened.currentStep).toBe("CORRECTION_REQUIRED");
    expect(opened.overallStatus).toBe("ACTION_REQUIRED");
    expect(opened.nodes.find((n) => n.key === "CORRECTION_REQUIRED")?.remarks).toBe("Fix father name");

    const resolved = buildLifecycle([
      ev("REGISTRATION_SUBMITTED", "2026-12-11T03:48:00Z"),
      ev("REGISTRATION_CORRECTION", "2026-12-11T04:36:00Z"),
      ev("REGISTRATION_UPDATED", "2026-12-11T05:00:00Z"),
      ev("REGISTRATION_RESUBMITTED", "2026-12-11T05:00:01Z"),
    ]);
    expect(status(resolved, "CORRECTION_REQUIRED")).toBe("DONE");
    expect(status(resolved, "RESUBMITTED")).toBe("DONE");
    expect(resolved.currentStep).toBe("HR_VERIFICATION");
  });

  it("a full run to issue is completed and green", () => {
    const d = buildLifecycle([
      ev("REGISTRATION_FORM_OPENED", "2026-12-11T03:45:00Z"),
      ev("REGISTRATION_SUBMITTED", "2026-12-11T03:48:00Z"),
      ev("HR_VERIFICATION_COMPLETED", "2026-12-11T04:35:00Z"),
      ev("REGISTRATION_APPROVED", "2026-12-11T04:35:00Z"),
      ev("QR_GENERATED", "2026-12-11T04:35:00Z"),
      ev("MANAGEMENT_APPROVED", "2026-12-11T04:40:00Z"),
      ev("ID_CARD_GENERATED", "2026-12-11T04:55:00Z"),
      ev("ID_CARD_PREVIEWED", "2026-12-11T04:55:01Z"),
      ev("ID_CARD_DOWNLOADED", "2026-12-11T04:55:02Z"),
      ev("ID_CARD_ISSUED", "2026-12-11T05:10:00Z"),
    ]);
    expect(d.nodes.filter((n) => !n.branch).every((n) => n.status === "DONE")).toBe(true);
    expect(d.overallStatus).toBe("COMPLETED");
    expect(d.currentStep).toBeNull();
  });

  it("a rejection is red and becomes the current step", () => {
    const d = buildLifecycle([ev("REGISTRATION_SUBMITTED", "2026-12-11T03:48:00Z"), ev("REGISTRATION_REJECT", "2026-12-11T04:00:00Z")]);
    expect(status(d, "HR_APPROVAL")).toBe("REJECTED");
    expect(d.currentStep).toBe("HR_APPROVAL");
    expect(d.overallStatus).toBe("REJECTED");
  });

  it("employees approved before tracking use stored facts, flagged as such", () => {
    const d = buildLifecycle([], {
      registration: { id: 1, referenceNo: "REG-1", statusCode: "APPROVED", createdAt: new Date("2025-01-01T00:00:00Z"), reviewedAt: new Date("2025-01-02T00:00:00Z"), reviewedByName: "Old HR", hrRemarks: null },
      employee: { id: 5, employeeCode: "BSC-DVG-0001", createdAt: new Date("2025-01-02T00:00:00Z"), createdByName: null },
      qr: { createdAt: new Date("2025-01-02T00:00:00Z"), isActive: true },
    });
    const hr = d.nodes.find((n) => n.key === "HR_APPROVAL")!;
    expect(hr.status).toBe("DONE");
    expect(hr.source).toBe("record");
    expect(hr.by).toBe("Old HR");
    // Approval created the employee and the QR code, so on-boarding is complete.
    expect(d.nodes.filter((n) => !n.branch).every((n) => n.status === "DONE")).toBe(true);
    expect(d.nodes.find((n) => n.key === "ID_CARD_ISSUED")!.source).toBe("record");
    expect(d.overallStatus).toBe("COMPLETED");
    expect(d.currentStep).toBeNull();
  });

  it("employees added directly by HR complete the lifecycle from their record", () => {
    const d = buildLifecycle([], {
      employee: { id: 6, employeeCode: "BSC-BLG-0001", createdAt: new Date("2026-12-01T00:00:00Z"), createdByName: "HR Admin" },
      qr: { createdAt: new Date("2026-12-01T00:00:00Z"), isActive: true },
    });
    expect(d.overallStatus).toBe("COMPLETED");
    const initiated = d.nodes.find((n) => n.key === "REGISTRATION_INITIATED")!;
    expect(initiated.status).toBe("DONE");
    expect(initiated.source).toBe("record");
    expect(initiated.by).toBe("HR Admin");
  });

  it("an approved employee without a QR code waits at QR code generation", () => {
    const d = buildLifecycle([], {
      employee: { id: 7, employeeCode: "BSC-BLG-0002", createdAt: new Date("2026-12-01T00:00:00Z"), createdByName: "HR Admin" },
    });
    expect(status(d, "MANAGEMENT_APPROVAL")).toBe("DONE");
    expect(d.currentStep).toBe("ID_CARD_GENERATION");
    expect(d.overallStatus).toBe("IN_PROGRESS");
  });

  it("recorded events are never overwritten by record facts", () => {
    const d = buildLifecycle([ev("REGISTRATION_SUBMITTED", "2026-12-12T10:00:00Z"), ev("MANAGEMENT_REJECTED", "2026-12-12T11:00:00Z")], {
      registration: { id: 2, referenceNo: "REG-2", statusCode: "APPROVED", createdAt: new Date("2026-12-12T10:00:00Z"), reviewedAt: new Date("2026-12-12T10:30:00Z"), reviewedByName: "HR", hrRemarks: null },
      employee: { id: 8, employeeCode: "BSC-DVG-0099", createdAt: new Date("2026-12-12T10:30:00Z"), createdByName: "HR" },
    });
    expect(status(d, "MANAGEMENT_APPROVAL")).toBe("REJECTED");
    expect(d.overallStatus).toBe("REJECTED");
  });

  it("HR or Admin approval with card issuance completes the entire main lifecycle", () => {
    const d = buildLifecycle([
      ev("REGISTRATION_SUBMITTED", "2026-12-12T10:00:00Z"),
      ev("HR_VERIFICATION_COMPLETED", "2026-12-12T10:05:00Z"),
      ev("REGISTRATION_APPROVED", "2026-12-12T10:05:01Z"),
      ev("QR_GENERATED", "2026-12-12T10:05:02Z"),
      ev("MANAGEMENT_APPROVED", "2026-12-12T10:05:03Z"),
      ev("ID_CARD_GENERATED", "2026-12-12T10:05:04Z"),
      ev("ID_CARD_ISSUED", "2026-12-12T10:05:05Z"),
    ]);
    expect(d.nodes.filter((n) => !n.branch).every((n) => n.status === "DONE")).toBe(true);
    expect(d.overallStatus).toBe("COMPLETED");
    expect(d.currentStep).toBeNull();
  });
});
