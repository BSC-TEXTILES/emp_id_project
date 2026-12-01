import { readdir, readFile } from "fs/promises";
import path from "path";
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { createWorkbook } from "../lib/exports/xlsx";

const PHOTO_DIR = path.join(process.cwd(), "backend/storage/photos/employees");

async function firstTwoPhotos(): Promise<{ a: Buffer; b: Buffer }> {
  const folders = await readdir(PHOTO_DIR, { withFileTypes: true });
  const files: string[] = [];
  for (const folder of folders) {
    if (!folder.isDirectory()) continue;
    const entries = await readdir(path.join(PHOTO_DIR, folder.name));
    for (const entry of entries) files.push(path.join(PHOTO_DIR, folder.name, entry));
    if (files.length >= 2) break;
  }
  if (files.length < 2) throw new Error("Two saved employee photos are required for this test");
  return { a: await readFile(files[0]), b: await readFile(files[1]) };
}

describe("employee Excel photos and addresses", () => {
  let photoA: Buffer;
  let photoB: Buffer;

  beforeAll(async () => {
    const photos = await firstTwoPhotos();
    photoA = photos.a;
    photoB = photos.b;
  });

  it("keeps each photograph on its own employee row after reopening the workbook", async () => {
    const buffer = await createWorkbook(
      [
        {
          name: "Employee Export",
          columns: [
            { header: "Employee Photo", key: "photo", width: 14 },
            { header: "Employee ID", key: "employeeCode", width: 18 },
            { header: "Employee Name", key: "fullName", width: 24 },
            { header: "Mobile Number", key: "mobile", width: 16, numFmt: "@" },
            { header: "Complete Address", key: "fullAddress", width: 42 },
            { header: "Branch / Location", key: "location", width: 20 },
            { header: "Joining Date", key: "joiningDate", width: 16, numFmt: "@" },
          ],
          rows: [
            {
              photo: "",
              employeeCode: "BSC-DVG-0001",
              fullName: "First Employee",
              mobile: "9845000001",
              fullAddress: "12, Main Road, Davanagere, Karnataka, 577001, India",
              location: "Davanagere",
              joiningDate: "01 Sep 2026",
            },
            {
              photo: "",
              employeeCode: "BSC-DVG-0002",
              fullName: "Second Employee",
              mobile: "9845000002",
              fullAddress: "Not Available",
              location: "Bengaluru",
              joiningDate: "2026-09-02",
            },
            {
              photo: "",
              employeeCode: "BSC-DVG-0003",
              fullName: "Third Employee",
              mobile: "9845000003",
              fullAddress: "Not Available",
              location: "Not Available",
              joiningDate: "2026-09-03",
            },
          ],
          photoColumnKey: "photo",
          photoData: new Map<number, Uint8Array>([
            [1, new Uint8Array(photoA)],
            [2, new Uint8Array(photoB)],
          ]),
          rowHeight: 62,
          freezeCols: 3,
        },
      ],
      { title: "Employee Export", company: "BSC Textiles" },
    );

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as never);
    const sheet = workbook.worksheets[0];

    // Header row is frozen and filterable; dates use YYYY-MM-DD.
    expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 3 });
    expect(sheet.autoFilter).toBeTruthy();
    expect(sheet.getCell("G4").value).toBe("2026-09-01");
    expect(sheet.getCell("G5").value).toBe("2026-09-02");

    // Each employee keeps their own identity, contact and address.
    expect(sheet.getCell("B4").value).toBe("BSC-DVG-0001");
    expect(sheet.getCell("C4").value).toBe("First Employee");
    expect(sheet.getCell("D4").value).toBe("9845000001");
    expect(sheet.getCell("E4").value).toBe("12, Main Road, Davanagere, Karnataka, 577001, India");
    expect(sheet.getCell("F4").value).toBe("Davanagere");
    expect(sheet.getCell("B5").value).toBe("BSC-DVG-0002");
    expect(sheet.getCell("E5").value).toBe("Not Available");
    expect(sheet.getCell("A6").value).toBe("Not Available");

    // Two distinct photographs, anchored on rows 4 and 5 — never swapped or merged.
    const images = sheet.getImages();
    expect(images).toHaveLength(2);
    const rowsForImages = images.map((image) => (image.range.tl as { nativeRow: number }).nativeRow).sort();
    expect(rowsForImages).toEqual([3, 4]);

    const embedded = (workbook.model.media ?? []).map((media) => Buffer.from(media.buffer));
    expect(embedded).toHaveLength(2);
    const byRow = new Map<number, Buffer>();
    images.forEach((image) => {
      const media = workbook.model.media?.[image.imageId];
      if (media) byRow.set((image.range.tl as { nativeRow: number }).nativeRow, Buffer.from(media.buffer));
    });
    expect(byRow.get(3)?.equals(photoA)).toBe(true);
    expect(byRow.get(4)?.equals(photoB)).toBe(true);
  });

  it("embeds both employee photographs and unique QR codes in the 18-column directory across BEL, DAV, and SHI", async () => {
    const { generateQrPng, qrVerifyUrl } = await import("../lib/qr");
    const qr1 = await generateQrPng(qrVerifyUrl("token-bel-001"), 240);
    const qr2 = await generateQrPng(qrVerifyUrl("token-dav-002"), 240);
    const qr3 = await generateQrPng(qrVerifyUrl("token-shi-003"), 240);

    const buffer = await createWorkbook(
      [
        {
          name: "Employee Directory",
          columns: [
            { header: "Employee ID", key: "employeeCode", width: 16 },
            { header: "Employee Photograph", key: "photo", width: 16 },
            { header: "Employee QR Code", key: "qrCode", width: 16 },
            { header: "Employee Name", key: "fullName", width: 24 },
            { header: "Father's / Husband's Name", key: "guardianDisplay", width: 26 },
            { header: "Date of Birth", key: "dateOfBirth", width: 16, numFmt: "@" },
            { header: "Gender", key: "gender", width: 12 },
            { header: "Mobile Number", key: "mobile", width: 16, numFmt: "@" },
            { header: "Email Address", key: "email", width: 26 },
            { header: "Department", key: "department", width: 20 },
            { header: "Team", key: "team", width: 18 },
            { header: "Section", key: "section", width: 18 },
            { header: "Designation", key: "designation", width: 22 },
            { header: "Store Location", key: "location", width: 20 },
            { header: "Permanent Address", key: "permanentAddress", width: 34 },
            { header: "Present Address", key: "presentAddress", width: 34 },
            { header: "Date of Joining", key: "joiningDate", width: 16, numFmt: "@" },
            { header: "Employment Status", key: "status", width: 18 },
          ],
          rows: [
            {
              employeeCode: "BSC-BEL-0001",
              photo: "",
              qrCode: "",
              fullName: "Asha Kulkarni",
              guardianDisplay: "Husband: Rajesh Kulkarni",
              dateOfBirth: "1994-03-12",
              gender: "FEMALE",
              mobile: "9845001001",
              email: "asha@bsctextiles.com",
              department: "Sarees",
              team: "Showroom A",
              section: "Silk",
              designation: "Sales Executive",
              location: "Belagavi",
              permanentAddress: "Belagavi, Karnataka",
              presentAddress: "Belagavi, Karnataka",
              joiningDate: "2024-01-10",
              status: "Active",
            },
            {
              employeeCode: "BSC-DAV-0002",
              photo: "",
              qrCode: "",
              fullName: "Ravi Kumar",
              guardianDisplay: "Father: Suresh Kumar",
              dateOfBirth: "1992-07-22",
              gender: "MALE",
              mobile: "9845002002",
              email: "ravi@bsctextiles.com",
              department: "Men's Wear",
              team: "Floor 2",
              section: "Formal",
              designation: "Assistant Manager",
              location: "Davangere",
              permanentAddress: "Davangere, Karnataka",
              presentAddress: "Davangere, Karnataka",
              joiningDate: "2023-06-15",
              status: "Active",
            },
            {
              employeeCode: "BSC-SHI-0003",
              photo: "",
              qrCode: "",
              fullName: "Kiran Shetty",
              guardianDisplay: "Father: Mohan Shetty",
              dateOfBirth: "1996-11-05",
              gender: "MALE",
              mobile: "9845003003",
              email: "kiran@bsctextiles.com",
              department: "Billing",
              team: "Cashier Desk",
              section: "Counter 1",
              designation: "Cashier",
              location: "Shivamogga",
              permanentAddress: "Shivamogga, Karnataka",
              presentAddress: "Shivamogga, Karnataka",
              joiningDate: "2025-02-01",
              status: "Active",
            },
          ],
          photoColumnKey: "photo",
          photoData: new Map<number, Uint8Array>([
            [1, new Uint8Array(photoA)],
            [2, new Uint8Array(photoB)],
          ]),
          qrColumnKey: "qrCode",
          qrData: new Map<number, Uint8Array>([
            [1, new Uint8Array(qr1)],
            [2, new Uint8Array(qr2)],
            [3, new Uint8Array(qr3)],
          ]),
          rowHeight: 65,
          freezeCols: 4,
        },
      ],
      { title: "Employee Master Management Workbook", company: "BSC Textiles" },
    );

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as never);
    const sheet = workbook.worksheets[0];

    expect(sheet.name).toBe("Employee Directory");
    expect(sheet.getCell("A4").value).toBe("BSC-BEL-0001");
    expect(sheet.getCell("E4").value).toBe("Husband: Rajesh Kulkarni");
    expect(sheet.getCell("K4").value).toBe("Showroom A");
    expect(sheet.getCell("N4").value).toBe("Belagavi");
    expect(sheet.getCell("N5").value).toBe("Davangere");
    expect(sheet.getCell("N6").value).toBe("Shivamogga");
    // Row 6 has no photo -> graceful placeholder; still has QR code
    expect(sheet.getCell("B6").value).toBe("Not Available");

    // 2 photos (rows 3, 4 in 0-indexed) + 3 QR codes (rows 3, 4, 5 in 0-indexed) = 5 embedded images
    const images = sheet.getImages();
    expect(images).toHaveLength(5);
    const qrImages = images.filter((img) => Math.floor((img.range.tl as { nativeCol: number }).nativeCol) === 2);
    expect(qrImages).toHaveLength(3);
  });
});
