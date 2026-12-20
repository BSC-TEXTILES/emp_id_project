import { query } from "../database/connection";

export type LoginCandidateUser = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  passwordHash: string;
  roleId: number;
  locationId: number | null;
  teamId: number | null;
  employeeId: number | null;
  language: string | null;
  dataScope: string;
  status: string;
  roleCode: string;
};

export type MatchedEmployeeRow = {
  id: number;
  employeeCode: string;
  email: string | null;
  mobile: string;
  altMobile: string | null;
};

/** Strips everything except digits and returns the trailing 10 digits when at least 10 digits exist. */
export function normalizePhoneLast10(raw: string | null | undefined): string {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

const NORM_PHONE_SQL = (col: string) =>
  `RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(${col}, ''), ' ', ''), '-', ''), '+', ''), '(', ''), ')', ''), '.', ''), 10)`;

/**
 * Finds all user accounts matching an Email, Mobile Number, or Employee ID,
 * including accounts whose email/phone matches an employee record even if
 * `users.employeeId` has not been linked yet.
 */
export async function findLoginCandidates(identifierRaw: string): Promise<{
  candidates: LoginCandidateUser[];
  matchedEmployees: MatchedEmployeeRow[];
}> {
  const trimmed = identifierRaw.trim();
  if (!trimmed) return { candidates: [], matchedEmployees: [] };

  const lower = trimmed.toLowerCase();
  const upper = trimmed.toUpperCase();
  const last10 = normalizePhoneLast10(trimmed);
  const emailWithDomain = !lower.includes("@") ? `${lower}@bsctextiles.com` : null;

  // 1. Find employees matching Employee ID, email, or mobile / alternate mobile.
  const empConditions: string[] = [
    "UPPER(TRIM(`employeeCode`)) = ?",
    "LOWER(TRIM(COALESCE(`email`, ''))) = ?",
  ];
  const empParams: unknown[] = [upper, lower];
  if (last10) {
    empConditions.push(`${NORM_PHONE_SQL("`mobile`")} = ?`);
    empParams.push(last10);
    empConditions.push(`${NORM_PHONE_SQL("`altMobile`")} = ?`);
    empParams.push(last10);
  }

  const matchedEmployees = await query<MatchedEmployeeRow[]>(
    `SELECT \`id\`, \`employeeCode\`, \`email\`, \`mobile\`, \`altMobile\`
     FROM \`employees\`
     WHERE ${empConditions.join(" OR ")}`,
    empParams,
  );

  const empIds = matchedEmployees.map((e) => e.id);
  const empEmails = [...new Set(matchedEmployees.map((e) => e.email?.trim().toLowerCase()).filter((v): v is string => Boolean(v)))];
  const empPhones = [
    ...new Set(
      matchedEmployees
        .flatMap((e) => [normalizePhoneLast10(e.mobile), normalizePhoneLast10(e.altMobile)])
        .filter(Boolean),
    ),
  ];

  // 2. Find all user accounts matching directly or via any matched employee.
  const userConditions: string[] = ["LOWER(TRIM(`u`.`email`)) = ?"];
  const userParams: unknown[] = [lower];

  if (emailWithDomain) {
    userConditions.push("LOWER(TRIM(`u`.`email`)) = ?");
    userParams.push(emailWithDomain);
  }
  if (last10) {
    userConditions.push(`${NORM_PHONE_SQL("`u`.`phone`")} = ?`);
    userParams.push(last10);
  }
  if (empIds.length > 0) {
    userConditions.push(`\`u\`.\`employeeId\` IN (${empIds.map(() => "?").join(", ")})`);
    userParams.push(...empIds);
  }
  if (empEmails.length > 0) {
    userConditions.push(`LOWER(TRIM(\`u\`.\`email\`)) IN (${empEmails.map(() => "?").join(", ")})`);
    userParams.push(...empEmails);
  }
  if (empPhones.length > 0) {
    userConditions.push(`${NORM_PHONE_SQL("`u`.`phone`")} IN (${empPhones.map(() => "?").join(", ")})`);
    userParams.push(...empPhones);
  }

  const rows = await query<LoginCandidateUser[]>(
    `SELECT \`u\`.\`id\`, \`u\`.\`name\`, \`u\`.\`email\`, \`u\`.\`phone\`, \`u\`.\`passwordHash\`,
            \`u\`.\`roleId\`, \`u\`.\`locationId\`, \`u\`.\`teamId\`, \`u\`.\`employeeId\`,
            \`u\`.\`language\`, \`u\`.\`dataScope\`, \`u\`.\`status\`, \`r\`.\`code\` AS \`roleCode\`
     FROM \`users\` \`u\`
     INNER JOIN \`roles\` \`r\` ON \`r\`.\`id\` = \`u\`.\`roleId\`
     WHERE ${userConditions.join(" OR ")}`,
    userParams,
  );

  // Prefer ACTIVE accounts and direct matches over fallback matches.
  const empIdSet = new Set(empIds);
  const candidates = sortLoginCandidates(rows, trimmed, empIdSet);

  return { candidates, matchedEmployees };
}

export function scoreLoginCandidate(
  candidate: LoginCandidateUser,
  identifierRaw: string,
  empIdSet: ReadonlySet<number>,
): number {
  const lower = identifierRaw.trim().toLowerCase();
  const last10 = normalizePhoneLast10(identifierRaw);
  const emailWithDomain = !lower.includes("@") ? `${lower}@bsctextiles.com` : null;
  const uEmail = candidate.email.trim().toLowerCase();

  if (uEmail === lower) return 0;
  if (candidate.employeeId != null && empIdSet.has(candidate.employeeId)) return 1;
  if (last10 && normalizePhoneLast10(candidate.phone) === last10) return 2;
  if (emailWithDomain && uEmail === emailWithDomain) return 3;
  return 4;
}

export function sortLoginCandidates(
  rows: readonly LoginCandidateUser[],
  identifierRaw: string,
  empIdSet: ReadonlySet<number>,
): LoginCandidateUser[] {
  return [...rows].sort((a, b) => {
    const aActive = a.status === "ACTIVE" ? 0 : 1;
    const bActive = b.status === "ACTIVE" ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    return scoreLoginCandidate(a, identifierRaw, empIdSet) - scoreLoginCandidate(b, identifierRaw, empIdSet);
  });
}
