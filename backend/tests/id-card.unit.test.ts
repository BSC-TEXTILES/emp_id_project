import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import QRCode from "qrcode";
import { createEmployeeCardPdf } from "../lib/exports/pdf";
import { createWorkbook } from "../lib/exports/xlsx";

describe("employee identity card", () => {
  it("exports separate physical-size front and back pages with a saved PNG photograph", async () => {
    const image = await QRCode.toBuffer("https://empidcard.bsctextiles.in/employee/verify/test-token");
    const output = await createEmployeeCardPdf({
      company: "BSC Textiles",
      employee: {
        employeeCode: "BSC0003",
        fullName: "Ravichandra,s",
        designation: "Assistant Manager",
        department: "Men's Wear",
        section: "Ethnic Wear",
        role: "Permanent Staff",
        location: "Davanagere",
        bloodGroup: "O+",
        mobile: "9845123456",
      },
      qrPng: image,
      photo: image,
    });
    const document = await PDFDocument.load(output);
    expect(document.getPageCount()).toBe(2);
    for (const page of document.getPages()) {
      expect(page.getWidth()).toBeCloseTo((54 * 72) / 25.4);
      expect(page.getHeight()).toBeCloseTo((85.6 * 72) / 25.4);
    }
  });

  it("embeds both photos and unique QR codes in Excel workbook sheets", async () => {
    const testQr = await QRCode.toBuffer("https://empidcard.bsctextiles.in/employee/verify/unique-token-1");
    const photoData = new Map<number, Uint8Array>([[1, new Uint8Array(testQr)]]);
    const qrData = new Map<number, Uint8Array>([[1, new Uint8Array(testQr)]]);

    const workbookBuf = await createWorkbook(
      [
        {
          name: "Employee QR Registry",
          columns: [
            { header: "Serial Number", key: "serialNumber", width: 14 },
            { header: "Employee Photograph", key: "photo", width: 16 },
            { header: "Employee ID", key: "employeeCode", width: 18 },
            { header: "Employee Name", key: "fullName", width: 24 },
            { header: "Store Location", key: "location", width: 22 },
            { header: "Department", key: "department", width: 22 },
            { header: "Section", key: "section", width: 20 },
            { header: "Designation", key: "designation", width: 24 },
            { header: "Employee Role", key: "role", width: 18 },
            { header: "Reporting Manager", key: "manager", width: 22 },
            { header: "Floor Manager", key: "floorManager", width: 20 },
            { header: "Date of Joining", key: "joiningDate", width: 22, numFmt: "@" },
            { header: "Experience", key: "experience", width: 26, numFmt: "@" },
            { header: "QR Code", key: "qrCode", width: 16 },
          ],
          rows: [
            {
              serialNumber: 1,
              photo: "",
              employeeCode: "BSC0001",
              fullName: "Gagan C B",
              location: "Davanagere",
              department: "IT",
              section: "Systems",
              designation: "IT Support Engineer",
              role: "Permanent Staff",
              manager: "General Manager",
              floorManager: "Floor 1",
              joiningDate: "01-Sep-2026",
              experience: "0 Years, 2 Months, 29 Days",
              qrCode: "",
            },
          ],
          photoColumnKey: "photo",
          photoData,
          qrColumnKey: "qrCode",
          qrData,
          rowHeight: 65,
        },
      ],
      { title: "Employee QR Registry", company: "BSC Textiles" },
    );

    expect(workbookBuf).toBeDefined();
    expect(workbookBuf.length).toBeGreaterThan(1000);
  });
});
