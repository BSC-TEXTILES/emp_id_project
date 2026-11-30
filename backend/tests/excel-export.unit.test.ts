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
});
