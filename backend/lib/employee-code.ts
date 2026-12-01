import type { DbTypes as Prisma } from "../database/types";
import { HttpError } from "./http";
import { getSettings, DEFAULT_LOCATION_MAP } from "./settings";

/**
 * Resolves a normalized uppercase 3-letter location code (e.g. DVG, SHV, BLG).
 */
export function resolveLocationCode(
  locationInput?: string | null,
  locationMap: Record<string, string> = DEFAULT_LOCATION_MAP,
  defaultCode = "DVG",
): string {
  if (!locationInput || typeof locationInput !== "string") {
    return defaultCode.toUpperCase();
  }

  const cleaned = locationInput.trim().toLowerCase();
  if (locationMap[cleaned]) {
    return locationMap[cleaned].toUpperCase();
  }

  // Check substring matches (e.g. "Davangere Showroom" -> "davangere")
  for (const [key, code] of Object.entries(locationMap)) {
    if (key !== "default" && cleaned.includes(key)) {
      return code.toUpperCase();
    }
  }

  // If already a clean 3-4 letter code, return as-is uppercase
  if (/^[A-Z]{2,5}$/i.test(cleaned)) {
    return cleaned.toUpperCase();
  }

  return defaultCode.toUpperCase();
}

/**
 * Generates the next sequential employee ID in the required BSC-LOCATION-SEQUENCE format
 * (e.g. BSC-DVG-0001, BSC-SHV-0001, BSC-BLG-0001).
 *
 * Requirements:
 * - Atomic database transaction with row-level lock (FOR UPDATE).
 * - Location-isolated counters persisted independently in id_sequences.
 * - Prevents duplicate IDs under simultaneous concurrent requests.
 * - Never reuses deleted IDs; counters monotonically increase.
 */
export async function generateEmployeeCode(
  tx: Prisma.TransactionClient,
  options?: {
    location?: string | null;
    prefix?: string;
    padding?: number;
    defaultLocationCode?: string;
  },
): Promise<string> {
  const settings = await getSettings();
  const prefix = (options?.prefix || settings.employeeIdPrefix || "BSC").toUpperCase();
  const padding = options?.padding || settings.employeeIdPadding || 4;
  const locCode = resolveLocationCode(
    options?.location,
    settings.locationCodeMap,
    options?.defaultLocationCode || settings.defaultLocationCode || "DVG",
  );

  const seqName = `employee_${locCode.toLowerCase()}`;

  // Ensure sequence counter row exists
  await tx.$executeRaw`INSERT IGNORE INTO id_sequences (name, value, updatedAt) VALUES (${seqName}, 0, NOW())`;

  // Row-lock the counter for this location to guarantee thread safety and uniqueness
  const rows = await tx.$queryRaw<{ value: number }[]>`
    SELECT value FROM id_sequences WHERE name = ${seqName} FOR UPDATE
  `;

  let next = Number(rows[0]?.value ?? 0) + 1;
  let candidate = `${prefix}-${locCode}-${String(next).padStart(padding, "0")}`;

  // Defensive: check for clash and skip ahead if ID exists in database
  for (let attempts = 0; attempts < 100; attempts++) {
    const clash = await tx.employee.findUnique({
      where: { employeeCode: candidate },
      select: { id: true },
    });
    if (!clash) break;
    next += 1;
    candidate = `${prefix}-${locCode}-${String(next).padStart(padding, "0")}`;
  }

  // Update sequence counter for this location
  await tx.idSequence.update({
    where: { name: seqName },
    data: { value: next },
  });

  return candidate;
}

export const nextEmployeeCode = generateEmployeeCode;

/**
 * Helper to display employee identity in the standard required format:
 * Full Name (BSC-DVG-0001)
 */
export function formatEmployeeDisplay(
  employeeOrName: string | { fullName?: string | null; employeeCode?: string | null } | null | undefined,
  employeeCode?: string | null,
): string {
  if (!employeeOrName) return "—";
  if (typeof employeeOrName === "object") {
    const name = employeeOrName.fullName?.trim() || "Unknown Employee";
    const code = employeeOrName.employeeCode?.trim() || "—";
    return `${name} (${code})`;
  }
  const name = employeeOrName ? employeeOrName.trim() : "Unknown Employee";
  const code = employeeCode ? employeeCode.trim() : "—";
  return `${name} (${code})`;
}

/**
 * Validates an HR-supplied employee code (for migrations/corrections) and advances the location sequence.
 */
export async function reserveManualEmployeeCode(
  tx: Prisma.TransactionClient,
  employeeCode: string,
  prefix = "BSC",
): Promise<string> {
  const code = employeeCode.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{2,29}$/.test(code)) {
    throw new HttpError(422, "Employee ID may only contain uppercase letters, numbers and hyphens");
  }

  const existing = await tx.employee.findUnique({
    where: { employeeCode: code },
    select: { id: true },
  });
  if (existing) {
    throw new HttpError(409, `Employee ID ${code} is already assigned`);
  }

  // Pattern: PREFIX-LOC-SEQUENCE or PREFIXSEQUENCE
  const match = code.match(new RegExp(`^${prefix}-([A-Z]{2,5})-(\\d+)$`)) ||
    code.match(new RegExp(`^${prefix}(\\d+)$`));

  if (match) {
    const locCode = match.length === 3 ? match[1].toLowerCase() : "default";
    const numeric = Number(match.length === 3 ? match[2] : match[1]);
    const seqName = `employee_${locCode}`;

    if (Number.isFinite(numeric)) {
      await tx.$executeRaw`INSERT IGNORE INTO id_sequences (name, value, updatedAt) VALUES (${seqName}, 0, NOW())`;
      const rows = await tx.$queryRaw<{ value: number }[]>`
        SELECT value FROM id_sequences WHERE name = ${seqName} FOR UPDATE
      `;
      if (Number(rows[0]?.value ?? 0) < numeric) {
        await tx.idSequence.update({
          where: { name: seqName },
          data: { value: numeric },
        });
      }
    }
  }

  return code;
}
