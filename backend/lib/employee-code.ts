import type { Prisma } from "@prisma/client";
import { HttpError } from "./http";

/**
 * Generates the next sequential employee code (e.g. BSC0001) inside the caller's
 * transaction. The sequence row is locked with SELECT ... FOR UPDATE so two
 * concurrent approvals can never receive the same number.
 */
export async function generateEmployeeCode(
  tx: Prisma.TransactionClient,
  prefix = "BSC",
  padding = 4,
): Promise<string> {
  await tx.$executeRaw`INSERT IGNORE INTO id_sequences (name, value, updatedAt) VALUES ('employee', 0, NOW())`;
  const rows = await tx.$queryRaw<{ value: number }[]>`
    SELECT value FROM id_sequences WHERE name = 'employee' FOR UPDATE
  `;
  let next = Number(rows[0]?.value ?? 0) + 1;
  let candidate = `${prefix}${String(next).padStart(padding, "0")}`;

  // Defensive: skip codes that already exist (e.g. imported manually).
  for (let attempts = 0; attempts < 50; attempts++) {
    const clash = await tx.employee.findUnique({ where: { employeeCode: candidate }, select: { id: true } });
    if (!clash) break;
    next += 1;
    candidate = `${prefix}${String(next).padStart(padding, "0")}`;
  }

  await tx.idSequence.update({ where: { name: "employee" }, data: { value: next } });
  return candidate;
}

export const nextEmployeeCode = generateEmployeeCode;

/** Validates an HR-supplied employee code (migration/correction) and keeps the sequence ahead. */
export async function reserveManualEmployeeCode(
  tx: Prisma.TransactionClient,
  employeeCode: string,
  prefix = "BSC",
): Promise<string> {
  const code = employeeCode.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{2,29}$/.test(code)) {
    throw new HttpError(422, "Employee ID may only contain letters, numbers and dashes");
  }
  const existing = await tx.employee.findUnique({ where: { employeeCode: code }, select: { id: true } });
  if (existing) throw new HttpError(409, `Employee ID ${code} is already assigned`);

  const match = code.match(new RegExp(`^${prefix}(\\d+)$`));
  if (match) {
    const numeric = Number(match[1]);
    if (Number.isFinite(numeric)) {
      await tx.$executeRaw`INSERT IGNORE INTO id_sequences (name, value, updatedAt) VALUES ('employee', 0, NOW())`;
      const rows = await tx.$queryRaw<{ value: number }[]>`
        SELECT value FROM id_sequences WHERE name = 'employee' FOR UPDATE
      `;
      if (Number(rows[0]?.value ?? 0) < numeric) {
        await tx.idSequence.update({ where: { name: "employee" }, data: { value: numeric } });
      }
    }
  }
  return code;
}
