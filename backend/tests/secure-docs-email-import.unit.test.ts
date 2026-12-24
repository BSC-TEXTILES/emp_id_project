import { describe, expect, it } from "vitest";
import {
  clampHeartbeatSeconds,
  decideDirectAccess,
  decideShareAccess,
  isShareRecipient,
  shareIsActive,
  sniffSecureDocType,
  type ShareState,
  type Viewer,
} from "../lib/secure-docs/policy";
import { formatStamp, toAscii, watermarkPdf, watermarkText } from "../lib/secure-docs/watermark";
import { escapeHtml, isValidEmail, renderEmail, retryDelayMs } from "../lib/email/templates";
import { categorize, mapColumns, maskValue, normalizeRow, parseAmount, parseDateValue } from "../lib/master-import/fields";
import { grantsToPermissionKeys, isValidGrant, resolveGrants } from "../lib/modules";

const ragvendra: Viewer = { id: 50, employeeId: 900, permissions: ["employee.self_service"] };
const other: Viewer = { id: 51, employeeId: 901, permissions: ["employee.self_service"] };
const admin: Viewer = { id: 1, employeeId: null, permissions: ["secure_docs.view", "secure_docs.manage", "secure_docs.download"] };
const floorManager: Viewer = { id: 7, employeeId: null, permissions: ["secure_docs.view", "secure_docs.upload", "secure_docs.share"] };

const share = (over: Partial<ShareState> = {}): ShareState => ({
  recipientUserId: null,
  recipientEmployeeId: 900,
  accessLevel: "VIEW_ONLY",
  expiresAt: null,
  revokedAt: null,
  ...over,
});
const doc = { uploadedById: 7, archivedAt: null };

describe("secure document access policy", () => {
  it("the recipient employee can open their own share, view-only", () => {
    const d = decideShareAccess(ragvendra, share(), doc);
    expect(d).toEqual({ allowed: true, via: "RECIPIENT", canDownload: false, canPrint: false });
  });

  it("another employee cannot open someone else's share (changed IDs)", () => {
    expect(decideShareAccess(other, share(), doc)).toEqual({ allowed: false, reason: "NOT_RECIPIENT" });
  });

  it("a share addressed to a user account matches that user only", () => {
    expect(isShareRecipient({ recipientUserId: 50, recipientEmployeeId: null }, ragvendra)).toBe(true);
    expect(isShareRecipient({ recipientUserId: 50, recipientEmployeeId: null }, other)).toBe(false);
    // An account without a linked employee never matches an employee share.
    expect(isShareRecipient({ recipientUserId: null, recipientEmployeeId: 900 }, { ...other, employeeId: null })).toBe(false);
  });

  it("revoked, expired and archived shares are refused", () => {
    expect(decideShareAccess(ragvendra, share({ revokedAt: new Date() }), doc)).toMatchObject({ allowed: false, reason: "REVOKED" });
    expect(decideShareAccess(ragvendra, share({ expiresAt: new Date(Date.now() - 1000) }), doc)).toMatchObject({ allowed: false, reason: "EXPIRED" });
    expect(decideShareAccess(ragvendra, share(), { ...doc, archivedAt: new Date() })).toMatchObject({ allowed: false, reason: "ARCHIVED" });
    expect(shareIsActive({ expiresAt: new Date(Date.now() + 60_000), revokedAt: null })).toBe("ACTIVE");
  });

  it("download and print follow the share's access level", () => {
    expect(decideShareAccess(ragvendra, share({ accessLevel: "VIEW_DOWNLOAD" }), doc)).toMatchObject({ canDownload: true, canPrint: false });
    expect(decideShareAccess(ragvendra, share({ accessLevel: "VIEW_DOWNLOAD_PRINT" }), doc)).toMatchObject({ canDownload: true, canPrint: true });
  });

  it("authorised administrators open any document with their own download/print rights", () => {
    expect(decideShareAccess(admin, share(), doc)).toEqual({ allowed: true, via: "ADMIN", canDownload: true, canPrint: false });
    expect(decideDirectAccess(admin, doc)).toMatchObject({ allowed: true, via: "ADMIN" });
  });

  it("the uploader may open their own upload; holding secure_docs.view alone is not enough", () => {
    expect(decideDirectAccess(floorManager, doc)).toMatchObject({ allowed: true, via: "UPLOADER", canDownload: false });
    expect(decideDirectAccess({ ...floorManager, id: 8 }, doc)).toEqual({ allowed: false, reason: "NO_PERMISSION" });
    expect(decideDirectAccess(ragvendra, doc)).toEqual({ allowed: false, reason: "NO_PERMISSION" });
  });

  it("file types are identified from content, not the extension", () => {
    expect(sniffSecureDocType(Buffer.from("%PDF-1.7 ..."), "x.xlsx")).toBe("application/pdf");
    expect(sniffSecureDocType(Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2]), "pay.xlsx")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(sniffSecureDocType(Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2]), "pay.zip")).toBeNull();
    expect(sniffSecureDocType(Buffer.from("MZ\x00\x00binary"), "evil.csv")).toBeNull();
    expect(sniffSecureDocType(Buffer.from("a,b\n1,2"), "data.csv")).toBe("text/csv");
    expect(sniffSecureDocType(Buffer.from("<html>"), "page.pdf")).toBeNull();
  });

  it("heartbeats cannot claim more viewing time than actually elapsed", () => {
    expect(clampHeartbeatSeconds(20, 20_000)).toBe(20);
    expect(clampHeartbeatSeconds(5000, 20_000)).toBe(25);
    expect(clampHeartbeatSeconds(-5, 20_000)).toBe(0);
    expect(clampHeartbeatSeconds("abc", 20_000)).toBe(0);
  });
});

describe("watermark", () => {
  const at = new Date(2026, 11, 15, 9, 5, 7);
  it("contains name, employee ID and time with seconds", () => {
    expect(formatStamp(at)).toBe("2026-12-15 09:05:07");
    expect(watermarkText({ name: "Ragvendra K", employeeCode: "BSC-DVG-0042", at })).toBe("Ragvendra K | BSC-DVG-0042 | 2026-12-15 09:05:07");
  });
  it("is printable with standard PDF fonts", () => {
    expect(toAscii("Gagan ಗಗನ್  É")).toBe("Gagan E");
  });
  it("stamps every page of a PDF", async () => {
    const { PDFDocument } = await import("pdf-lib");
    const src = await PDFDocument.create();
    src.addPage([595, 842]);
    src.addPage([595, 842]);
    const input = Buffer.from(await src.save());
    const { bytes, pageCount } = await watermarkPdf(input, { name: "Test User", employeeCode: "E1", at });
    expect(pageCount).toBe(2);
    expect(bytes.length).toBeGreaterThan(input.length);
    const out = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(out.getProducer()).toBe("BSC HRMS secure viewer");
  });
});

describe("email templates", () => {
  it("never puts the document in the email, only an authenticated link", () => {
    const mail = renderEmail("PAYSLIP_SHARED", { recipientName: "Ragvendra", documentTitle: "Payslip Nov 2026", sharedBy: "HR Manager", accessLevel: "VIEW_ONLY", link: "https://hrms.example/dashboard/my-documents?open=abc" });
    expect(mail.subject).toContain("Payslip Nov 2026");
    expect(mail.html).toContain("https://hrms.example/dashboard/my-documents?open=abc");
    expect(mail.html).toContain("view-only");
    expect(mail.text).toContain("does not contain the document");
  });
  it("escapes user-supplied text", () => {
    const mail = renderEmail("DOCUMENT_SHARED", { recipientName: "<script>x</script>", documentTitle: "A&B", link: "https://x" });
    expect(mail.html).not.toContain("<script>");
    expect(escapeHtml(`"'<>&`)).toBe("&quot;&#39;&lt;&gt;&amp;");
  });
  it("retries back off 1, 5, 15, 60, 240 minutes then 6 hours", () => {
    expect([1, 2, 3, 4, 5, 6, 9].map((a) => retryDelayMs(a) / 60_000)).toEqual([1, 5, 15, 60, 240, 360, 360]);
  });
  it("validates addresses strictly and rejects malformed addressparser tricks", () => {
    expect(isValidEmail("hr@bsctextiles.in")).toBe(true);
    expect(isValidEmail("not an email")).toBe(false);
    expect(isValidEmail("a@b")).toBe(false);
    expect(isValidEmail("a@b.com (comment <evil@x.org")).toBe(false);
    expect(isValidEmail("a@b.com <c@d.com>")).toBe(false);
    expect(isValidEmail("a@b\\@c.com")).toBe(false);
    expect(isValidEmail("a@b.com\r\nbcc:x@y.com")).toBe(false);
    expect(isValidEmail("a@b..com")).toBe(false);
  });
});

describe("employee master import: parsing", () => {
  it("recognises common header spellings and ignores unknown ones", () => {
    const { map, unmapped } = mapColumns(["Emp ID", "Employee Name", "Father's/Husband's Name", "DOB", "IFSC", "UAN No", "ESIC No", "Bank A/C No", "Remarks"]);
    expect(map).toMatchObject({ employeeCode: 0, fullName: 1, fatherName: 2, dateOfBirth: 3, ifscCode: 4, uanNumber: 5, esicNumber: 6, bankAccountNumber: 7 });
    expect(unmapped).toEqual(["Remarks"]);
  });

  it("parses Indian and Excel dates and rejects impossible ones", () => {
    expect(parseDateValue("05-03-1990")).toBe("1990-03-05");
    expect(parseDateValue("5/3/90")).toBe("1990-03-05");
    expect(parseDateValue("1990-03-05")).toBe("1990-03-05");
    expect(parseDateValue("05-Mar-1990")).toBe("1990-03-05");
    expect(parseDateValue("32856")).toBe("1989-12-14");
    expect(parseDateValue(new Date(Date.UTC(2020, 0, 2)))).toBe("2020-01-02");
    expect(parseDateValue("31-02-2020")).toBeNull();
    expect(parseDateValue("someday")).toBeNull();
  });

  it("normalises values and reports invalid data", () => {
    const { values, issues } = normalizeRow(
      { employeeCode: " bsc-dvg-0042 ", mobile: "+91 98450 12345", ifscCode: "sbin0001234", uanNumber: "1234", bankAccountNumber: 123456789012, employeePf: "12%", grossSalary: "₹18,500" },
      new Date(Date.UTC(2026, 11, 15)),
    );
    expect(values).toMatchObject({ employeeCode: "BSC-DVG-0042", mobile: "9845012345", ifscCode: "SBIN0001234", bankAccountNumber: "123456789012", employeePf: "12%", grossSalary: "18500" });
    expect(issues).toEqual([{ field: "uanNumber", severity: "error", message: "UAN must be 12 digits" }]);
  });

  it("blank cells are not values (they never overwrite data)", () => {
    const { values, issues } = normalizeRow({ employeeCode: "E1", fullName: "  ", email: "" });
    expect(values).toEqual({ employeeCode: "E1" });
    expect(issues).toEqual([]);
  });

  it("rejects bad mobile, IFSC, email and percentages on salary", () => {
    const { issues } = normalizeRow({ mobile: "12345", ifscCode: "SBIN1234567", email: "x@", grossSalary: "10%" });
    expect(issues.map((i) => i.field).sort()).toEqual(["email", "grossSalary", "ifscCode", "mobile"]);
  });

  it("amounts and rates", () => {
    expect(parseAmount("1,800.50")).toEqual({ value: 1800.5, percent: false });
    expect(parseAmount("Rs. 900")).toEqual({ value: 900, percent: false });
    expect(parseAmount("0.75%")).toEqual({ value: 0.75, percent: true });
    expect(parseAmount("-5")).toBeNull();
  });

  it("masks bank account numbers", () => {
    expect(maskValue("bankAccountNumber", "123456789012")).toBe("••••••••9012");
    expect(maskValue("ifscCode", "SBIN0001234")).toBe("SBIN0001234");
  });
});

describe("employee master import: classification", () => {
  const base = { hasCode: true, duplicateInFile: false, existsInDb: true, inScope: true, errorCount: 0, changeCount: 0 };
  it("never matches without an Employee ID", () => {
    expect(categorize({ ...base, hasCode: false, existsInDb: false })).toBe("MISSING_ID");
  });
  it("duplicate IDs in one file are held back", () => {
    expect(categorize({ ...base, duplicateInFile: true, changeCount: 3 })).toBe("DUPLICATE");
  });
  it("invalid data and out-of-scope employees are blocked", () => {
    expect(categorize({ ...base, errorCount: 1, changeCount: 2 })).toBe("INVALID");
    expect(categorize({ ...base, inScope: false })).toBe("INVALID");
  });
  it("new, matched-with-changes and unchanged", () => {
    expect(categorize({ ...base, existsInDb: false })).toBe("NEW");
    expect(categorize({ ...base, changeCount: 1 })).toBe("MATCHED");
    expect(categorize(base)).toBe("UNCHANGED");
  });
});

describe("new permission modules", () => {
  it("are valid grants that expand to the keys the APIs check", () => {
    for (const g of ["secure_documents:view", "secure_documents:create", "secure_documents:manage", "master_import:approve", "master_import:manage", "email_center:view"]) {
      expect(isValidGrant(g)).toBe(true);
    }
    expect(grantsToPermissionKeys(["secure_documents:create", "master_import:approve", "email_center:manage"]).sort()).toEqual(["email.manage", "master_import.commit", "secure_docs.share"]);
  });
  it("an individual deny overrides the role grant", () => {
    const grants = resolveGrants({ isSuperAdmin: false, role: ["secure_documents:view", "secure_documents:create"], teams: [], userGrants: [], userDenies: ["secure_documents:create"] });
    expect(grants).toEqual(["secure_documents:view"]);
  });
  it("Super Admin automatically holds the new modules", () => {
    const grants = resolveGrants({ isSuperAdmin: true, role: [], teams: [], userGrants: [], userDenies: [] });
    expect(grants).toEqual(expect.arrayContaining(["secure_documents:manage", "master_import:manage", "email_center:manage"]));
  });
});
