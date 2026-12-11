import crypto from "crypto";

function key(): Buffer {
  const source = process.env.APP_SECRET ?? "";
  if (source.length < 32) {
    throw new Error("APP_SECRET must be set to at least 32 characters in .env");
  }
  return crypto.createHash("sha256").update(source).digest();
}

/** AES-256-GCM encryption for sensitive fields (Aadhaar, PAN, bank account). */
export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${enc.toString("base64url")}`;
}

export function decryptSecret(payload: string | null | undefined): string | null {
  if (!payload) return null;
  const parts = payload.split(":");
  // Only the authenticated v1:iv:tag:data format is accepted. Anything else is
  // treated as unreadable (fail closed) instead of being returned as plain text,
  // so a value written around encryptSecret() can never surface unencrypted.
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  try {
    const iv = Buffer.from(parts[1], "base64url");
    const tag = Buffer.from(parts[2], "base64url");
    const data = Buffer.from(parts[3], "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    // If decryption fails for data in encrypted format, fail closed (return null)
    // This maintains security: tampered/corrupted ciphertext should not leak data
    return null;
  }
}

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function randomReference(prefix: string): string {
  const d = new Date();
  const date = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const rand = crypto.randomBytes(4).toString("hex").toUpperCase().slice(0, 6);
  return `${prefix}-${date}-${rand}`;
}

export function maskAadhaar(value: string | null): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, "");
  if (digits.length < 4) return "XXXX XXXX XXXX";
  return `XXXX XXXX ${digits.slice(-4)}`;
}

export function maskPan(value: string | null): string | null {
  if (!value) return null;
  if (value.length < 4) return "XXXXXXXXXX";
  return `${value.slice(0, 2)}XXXX${value.slice(-2)}`;
}

export function maskAccount(value: string | null): string | null {
  if (!value) return null;
  if (value.length <= 4) return "XXXX";
  return `${"X".repeat(Math.max(0, value.length - 4))}${value.slice(-4)}`;
}

export const maskBank = maskAccount;

export function timingSafeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}
