import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  maskAccount,
  maskAadhaar,
  maskPan,
  randomReference,
  sha256,
} from "../lib/crypto";
import { formatDate, titleCase, statusTone, toInputDate } from "../lib/format";
import { registrationSchema } from "../lib/validation";
import { detectMime } from "../lib/storage";

describe("crypto", () => {
  it("encrypts and decrypts sensitive values with AES-256-GCM", () => {
    const plain = "123456789012";
    const encrypted = encryptSecret(plain);
    expect(encrypted).not.toContain(plain);
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(decryptSecret(encrypted)).toBe(plain);
  });

  it("fails closed for tampered ciphertext", () => {
    const encrypted = encryptSecret("ABCDE1234F");
    const tampered = `${encrypted.slice(0, -4)}AAAA`;
    expect(decryptSecret(tampered)).toBeNull();
  });

  it("masks identifiers", () => {
    expect(maskAadhaar("123456789012")).toBe("XXXX XXXX 9012");
    expect(maskPan("ABCDE1234F")).toBe("ABXXXX4F");
    expect(maskAccount("123456789012")).toBe("XXXXXXXX9012");
  });

  it("hashes deterministically and generates unique references", () => {
    expect(sha256("abc")).toBe(sha256("abc"));
    expect(sha256("abc")).toHaveLength(64);
    const a = randomReference("REG");
    const b = randomReference("REG");
    expect(a).toMatch(/^REG-\d{8}-[A-F0-9]{6}$/);
    expect(a).not.toBe(b);
  });
});

describe("format helpers", () => {
  it("formats dates and labels", () => {
    expect(formatDate(null)).toBe("—");
    expect(formatDate("2026-01-15")).toContain("2026");
    expect(toInputDate("2026-01-15T00:00:00.000Z")).toBe("2026-01-15");
    expect(titleCase("EMPLOYEE_UPDATED")).toBe("Employee Updated");
    expect(statusTone("VERIFIED")).toBe("green");
    expect(statusTone("REJECTED")).toBe("red");
  });
});

describe("validation", () => {
  it("accepts a minimal valid registration", () => {
    const parsed = registrationSchema.safeParse({
      fullName: "Ravi Kumar",
      fatherName: "Suresh Kumar",
      dateOfBirth: "1995-05-15",
      mobile: "9876543210",
      currentAddress: "12 Main Road, Belagavi",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects missing or future date of birth", () => {
    const missingDob = registrationSchema.safeParse({
      fullName: "Ravi Kumar",
      fatherName: "Suresh Kumar",
      mobile: "9876543210",
      currentAddress: "12 Main Road, Belagavi",
    });
    expect(missingDob.success).toBe(false);

    const futureDob = registrationSchema.safeParse({
      fullName: "Ravi Kumar",
      fatherName: "Suresh Kumar",
      dateOfBirth: "2099-01-01",
      mobile: "9876543210",
      currentAddress: "12 Main Road, Belagavi",
    });
    expect(futureDob.success).toBe(false);
  });

  it("rejects invalid mobile, PAN and Aadhaar", () => {
    const parsed = registrationSchema.safeParse({
      fullName: "Ravi Kumar",
      fatherName: "Suresh Kumar",
      mobile: "12345",
      currentAddress: "12 Main Road",
      panNumber: "BADPAN",
      aadhaarNumber: "123",
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const keys = parsed.error.issues.map((i) => i.path.join("."));
      expect(keys).toContain("mobile");
      expect(keys).toContain("panNumber");
      expect(keys).toContain("aadhaarNumber");
    }
  });
});

describe("file signature detection", () => {
  it("recognises real signatures only", () => {
    expect(detectMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(detectMime(Buffer.from("%PDF-1.7"))).toBe("application/pdf");
    expect(detectMime(Buffer.from("MZ fake executable"))).toBeNull();
    expect(detectMime(Buffer.from("plain text"))).toBeNull();
  });
});
