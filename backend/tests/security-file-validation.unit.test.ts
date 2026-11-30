import { describe, it, expect } from "vitest";
import {
  detectMagicMime,
  inspectActiveContent,
  extractImageDimensions,
  validateAndSecureFile,
  sanitizeFormulaInjection,
} from "../lib/security/file-validator";

describe("Enterprise File Security & Magic Byte Validation", () => {
  it("detects genuine JPEG from magic bytes \xFF\xD8\xFF", () => {
    const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const detected = detectMagicMime(fakeJpeg);
    expect(detected).not.toBeNull();
    expect(detected?.mime).toBe("image/jpeg");
    expect(detected?.ext).toBe("jpg");
  });

  it("detects genuine PNG from magic bytes \x89PNG\r\n\x1a\n", () => {
    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const detected = detectMagicMime(fakePng);
    expect(detected).not.toBeNull();
    expect(detected?.mime).toBe("image/png");
    expect(detected?.ext).toBe("png");
  });

  it("detects genuine PDF from %PDF- signature", () => {
    const fakePdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n");
    const detected = detectMagicMime(fakePdf);
    expect(detected).not.toBeNull();
    expect(detected?.mime).toBe("application/pdf");
    expect(detected?.ext).toBe("pdf");
  });

  it("rejects dangerous DOS/Windows executable binaries (MZ header)", () => {
    const exeBuffer = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
    const activeCheck = inspectActiveContent(exeBuffer, "application/octet-stream");
    expect(activeCheck.safe).toBe(false);
    expect(activeCheck.reason).toContain("PE/MZ format");
  });

  it("rejects dangerous Linux ELF executable binaries", () => {
    const elfBuffer = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]);
    const activeCheck = inspectActiveContent(elfBuffer, "application/octet-stream");
    expect(activeCheck.safe).toBe(false);
    expect(activeCheck.reason).toContain("ELF format");
  });

  it("rejects PDFs with embedded active JavaScript or Launch scripts", () => {
    const maliciousPdf = Buffer.from("%PDF-1.4\n/Type /Action /S /JavaScript /JS (app.alert('XSS'))\n");
    const activeCheck = inspectActiveContent(maliciousPdf, "application/pdf");
    expect(activeCheck.safe).toBe(false);
    expect(activeCheck.reason).toContain("active JavaScript");
  });

  it("rejects shell scripts and webshells disguised as other files", () => {
    const shellScript = Buffer.from("#!/bin/bash\nrm -rf /\n");
    const activeCheck = inspectActiveContent(shellScript, "text/plain");
    expect(activeCheck.safe).toBe(false);
    expect(activeCheck.reason).toContain("shell script");

    const phpWebshell = Buffer.from("<?php system($_GET['cmd']); ?>");
    const phpCheck = inspectActiveContent(phpWebshell, "text/plain");
    expect(phpCheck.safe).toBe(false);
    expect(phpCheck.reason).toContain("active web script");
  });

  it("detects and rejects file extension and content mismatches", async () => {
    // A text file renamed to .pdf
    const spoofedFile = {
      name: "resume.pdf",
      size: 20,
      arrayBuffer: async () => Buffer.from("Hello this is plain text").buffer,
    };

    await expect(
      validateAndSecureFile(spoofedFile as any, {
        allowedTypes: ["application/pdf"],
        folder: "documents",
      }),
    ).rejects.toThrow(/Unsupported or unrecognised file format|File format/);
  });

  it("sanitizes CSV and Excel formula injection (CWE-1236)", () => {
    expect(sanitizeFormulaInjection("=1+1")).toBe("'=1+1");
    expect(sanitizeFormulaInjection("@SUM(A1:A10)")).toBe("'@SUM(A1:A10)");
    expect(sanitizeFormulaInjection("-2+3*cmd")).toBe("'-2+3*cmd");
    expect(sanitizeFormulaInjection("+919876543210")).toBe("'+919876543210");
    expect(sanitizeFormulaInjection("Normal Employee")).toBe("Normal Employee");
    expect(sanitizeFormulaInjection(12345)).toBe("12345");
  });

  it("validates genuine PNG dimensions accurately", () => {
    // Valid minimal PNG with 100x100 resolution in IHDR chunk
    const header = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdrLength = Buffer.alloc(4);
    ihdrLength.writeUInt32BE(13, 0);
    const ihdrType = Buffer.from("IHDR");
    const ihdrData = Buffer.alloc(13);
    ihdrData.writeUInt32BE(150, 0); // width 150
    ihdrData.writeUInt32BE(200, 4); // height 200
    ihdrData.writeUInt8(8, 8); // 8-bit depth

    const png = Buffer.concat([header, ihdrLength, ihdrType, ihdrData]);
    const dims = extractImageDimensions(png, "image/png");
    expect(dims).not.toBeNull();
    expect(dims?.width).toBe(150);
    expect(dims?.height).toBe(200);
  });
});
