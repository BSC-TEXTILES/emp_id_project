import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import QRCode from "qrcode";
import { createEmployeeCardPdf } from "../lib/exports/pdf";

describe("employee identity card", () => {
  it("exports separate physical-size front and back pages with a saved PNG photograph", async () => {
    const image = await QRCode.toBuffer("https://example.test/verify/test-token");
    const output = await createEmployeeCardPdf({ company: "BSC Textiles", employee: {
      employeeCode: "TEST-002", fullName: "Test Employee", designation: "Engineer", department: "IT", location: "Test Office", bloodGroup: null, mobile: ""
    }, qrPng: image, photo: image });
    const document = await PDFDocument.load(output);
    expect(document.getPageCount()).toBe(2);
    for (const page of document.getPages()) {
      expect(page.getWidth()).toBeCloseTo(54 * 72 / 25.4);
      expect(page.getHeight()).toBeCloseTo(85.6 * 72 / 25.4);
    }
  });
});
