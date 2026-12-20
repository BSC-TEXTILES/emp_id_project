/**
 * Exact Employee Search (Backend Enforced).
 *
 * Priority order:
 *  1. Employee ID / Employee Code (unique, highest priority)
 *  2. Active QR Verification Token
 *  3. Exact Registered Mobile / Alternate Mobile (if contact section visible)
 *  4. Exact Email / UAN / PF / ESI unique identifiers (if permitted)
 *  5. Exact Full Name (normalized whitespace, case-insensitive)
 *
 * Strict guarantees:
 *  - Never returns unrelated or partial-match employees.
 *  - Never mixes records when multiple employees have similar or duplicate names;
 *    returns empty results with `ambiguous: true` so the caller asks for Employee ID or Mobile.
 *  - Always respects the signed-in user's data scope and profile section permissions.
 */

import { query } from "../database/connection";
import { normalizePhoneLast10 } from "./auth-login";
import { tokenFromQrText } from "./attendance/constants";
import { TOKEN_PATTERN } from "./id-card/tokens";
import { employeeScopeSql, num } from "./attendance/common";
import type { SessionUser } from "./auth";
import { sectionAccess, type SectionAccess } from "./sections";

export type ExactMatchBy =
  | "EMPLOYEE_ID"
  | "QR_TOKEN"
  | "MOBILE"
  | "IDENTIFIER"
  | "FULL_NAME"
  | "AMBIGUOUS"
  | "NONE";

export type ExactEmployeeHit = {
  id: number;
  employeeCode: string;
  fullName: string;
  statusCode: string;
  statusName: string | null;
  locationId: number | null;
  locationCode: string | null;
  locationName: string | null;
  departmentId: number | null;
  department: string | null;
  section: string | null;
  designation: string | null;
  team: string | null;
  hasPhoto: boolean;
  photoUrl: string;
};

export type ExactSearchResponse = {
  employees: ExactEmployeeHit[];
  matchedBy: ExactMatchBy;
  ambiguous: boolean;
  matchCount: number;
  message: string | null;
};

export type ExactSearchFilters = {
  locationId?: number | null;
  departmentId?: number | null;
  sectionId?: number | null;
  designationId?: number | null;
  employmentTypeId?: number | null;
  teamId?: number | null;
  statusCode?: string | null;
  from?: string | null;
  to?: string | null;
};

const NORM_PHONE_SQL = (col: string) =>
  `RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(${col}, ''), ' ', ''), '-', ''), '+', ''), '(', ''), ')', ''), '.', ''), 10)`;

const BASE_SELECT = `
  SELECT e.id, e.employeeCode, e.fullName, e.statusCode, st.name AS statusName,
         e.locationId, loc.code AS locationCode, loc.name AS locationName,
         e.departmentId, d.name AS department, sec.name AS section, des.name AS designation,
         tm.name AS team, (e.photoPath IS NOT NULL AND e.photoPath <> '') AS hasPhoto
    FROM employees e
    LEFT JOIN employee_statuses st ON st.code = e.statusCode
    LEFT JOIN locations loc ON loc.id = e.locationId
    LEFT JOIN departments d ON d.id = e.departmentId
    LEFT JOIN employee_sections sec ON sec.id = e.sectionId
    LEFT JOIN designations des ON des.id = e.designationId
    LEFT JOIN users u ON u.employeeId = e.id
    LEFT JOIN teams tm ON tm.id = u.teamId
`;

type RawHit = Omit<ExactEmployeeHit, "hasPhoto" | "photoUrl"> & { hasPhoto: number };

function toHit(r: RawHit, access: SectionAccess): ExactEmployeeHit {
  const canDept = access.view.has("department");
  const canEmp = access.view.has("employment");
  const canPhoto = access.view.has("photo");
  return {
    id: r.id,
    employeeCode: r.employeeCode,
    fullName: r.fullName,
    statusCode: r.statusCode,
    statusName: r.statusName,
    locationId: canDept ? r.locationId : null,
    locationCode: canDept ? r.locationCode : null,
    locationName: canDept ? r.locationName : null,
    departmentId: canDept ? r.departmentId : null,
    department: canDept ? r.department : null,
    section: canDept ? r.section : null,
    designation: canEmp ? r.designation : null,
    team: canDept ? r.team : null,
    hasPhoto: canPhoto ? Boolean(num(r.hasPhoto)) : false,
    photoUrl: canPhoto ? `/api/employees/${r.id}/photo` : "",
  };
}

function normalizeName(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function buildScopeAndFilters(
  user: SessionUser,
  filters: ExactSearchFilters,
  access: SectionAccess,
): { whereSql: string; params: unknown[] } {
  const scope = employeeScopeSql(user, "e");
  const clauses = [scope.sql];
  const params: unknown[] = [...scope.params];

  if (access.view.has("department")) {
    if (filters.locationId) {
      clauses.push("e.locationId = ?");
      params.push(filters.locationId);
    }
    if (filters.departmentId) {
      clauses.push("e.departmentId = ?");
      params.push(filters.departmentId);
    }
    if (filters.sectionId) {
      clauses.push("e.sectionId = ?");
      params.push(filters.sectionId);
    }
  }
  if (access.view.has("employment")) {
    if (filters.designationId) {
      clauses.push("e.designationId = ?");
      params.push(filters.designationId);
    }
    if (filters.employmentTypeId) {
      clauses.push("e.employmentTypeId = ?");
      params.push(filters.employmentTypeId);
    }
    if (filters.from) {
      clauses.push("e.joiningDate >= ?");
      params.push(filters.from);
    }
    if (filters.to) {
      clauses.push("e.joiningDate <= ?");
      params.push(filters.to);
    }
  }
  if (filters.teamId) {
    clauses.push("u.teamId = ?");
    params.push(filters.teamId);
  }
  if (filters.statusCode) {
    clauses.push("e.statusCode = ?");
    params.push(filters.statusCode);
  }

  return { whereSql: clauses.join(" AND "), params };
}

export async function findExactEmployees(
  user: SessionUser,
  rawQuery: string,
  filters: ExactSearchFilters = {},
): Promise<ExactSearchResponse> {
  const q = rawQuery.trim();
  if (!q) {
    return { employees: [], matchedBy: "NONE", ambiguous: false, matchCount: 0, message: null };
  }

  const access = sectionAccess(user);
  const { whereSql, params } = buildScopeAndFilters(user, filters, access);

  // Priority 1: Exact Employee ID (highest priority, unique identifier)
  const upperCode = q.toUpperCase();
  const byCode = await query<RawHit[]>(
    `${BASE_SELECT} WHERE ${whereSql} AND UPPER(TRIM(e.employeeCode)) = ? LIMIT 2`,
    [...params, upperCode],
  );
  if (byCode.length === 1) {
    return {
      employees: [toHit(byCode[0], access)],
      matchedBy: "EMPLOYEE_ID",
      ambiguous: false,
      matchCount: 1,
      message: null,
    };
  }
  if (byCode.length > 1) {
    return {
      employees: [],
      matchedBy: "AMBIGUOUS",
      ambiguous: true,
      matchCount: byCode.length,
      message: "Multiple records conflict on this Employee ID. Contact HR Administrator.",
    };
  }

  // Priority 2: Exact Active QR Verification Token
  const candidateToken = tokenFromQrText(q);
  if (candidateToken && TOKEN_PATTERN.test(candidateToken)) {
    const byQr = await query<RawHit[]>(
      `${BASE_SELECT}
       INNER JOIN employee_qr_tokens qr ON qr.employeeId = e.id AND qr.isActive = 1 AND qr.token = ?
       WHERE ${whereSql}
       LIMIT 2`,
      [candidateToken, ...params],
    );
    if (byQr.length === 1) {
      return {
        employees: [toHit(byQr[0], access)],
        matchedBy: "QR_TOKEN",
        ambiguous: false,
        matchCount: 1,
        message: null,
      };
    }
  }

  // Priority 3: Exact Registered Mobile / Alternate Mobile (only if caller can see contact section)
  const looksLikePhone = /^[\d+\s\-().]{10,20}$/.test(q);
  const phone10 = looksLikePhone ? normalizePhoneLast10(q) : "";
  if (phone10 && access.view.has("contact")) {
    const byMobile = await query<RawHit[]>(
      `${BASE_SELECT} WHERE ${whereSql} AND (${NORM_PHONE_SQL("e.mobile")} = ? OR ${NORM_PHONE_SQL("e.altMobile")} = ?) LIMIT 5`,
      [...params, phone10, phone10],
    );
    if (byMobile.length === 1) {
      return {
        employees: [toHit(byMobile[0], access)],
        matchedBy: "MOBILE",
        ambiguous: false,
        matchCount: 1,
        message: null,
      };
    }
    if (byMobile.length > 1) {
      return {
        employees: [],
        matchedBy: "AMBIGUOUS",
        ambiguous: true,
        matchCount: byMobile.length,
        message: "Multiple employees match this mobile number. Please search with the exact Employee ID.",
      };
    }
  }

  // Priority 4: Exact Unique Identifiers (Email / UAN / PF / ESI)
  if (q.includes("@") && access.view.has("contact")) {
    const byEmail = await query<RawHit[]>(
      `${BASE_SELECT} WHERE ${whereSql} AND LOWER(TRIM(COALESCE(e.email, ''))) = ? LIMIT 5`,
      [...params, q.toLowerCase()],
    );
    if (byEmail.length === 1) {
      return {
        employees: [toHit(byEmail[0], access)],
        matchedBy: "IDENTIFIER",
        ambiguous: false,
        matchCount: 1,
        message: null,
      };
    }
    if (byEmail.length > 1) {
      return {
        employees: [],
        matchedBy: "AMBIGUOUS",
        ambiguous: true,
        matchCount: byEmail.length,
        message: "Multiple employees share this email address. Please enter the exact Employee ID.",
      };
    }
  }

  if (access.view.has("salary") && /^[A-Za-z0-9/\-]{6,40}$/.test(q)) {
    const upper = q.toUpperCase();
    const byStatutory = await query<RawHit[]>(
      `${BASE_SELECT}
       WHERE ${whereSql}
         AND (UPPER(TRIM(COALESCE(e.uanNumber, ''))) = ?
           OR UPPER(TRIM(COALESCE(e.pfMemberId, ''))) = ?
           OR UPPER(TRIM(COALESCE(e.esicNumber, ''))) = ?)
       LIMIT 5`,
      [...params, upper, upper, upper],
    );
    if (byStatutory.length === 1) {
      return {
        employees: [toHit(byStatutory[0], access)],
        matchedBy: "IDENTIFIER",
        ambiguous: false,
        matchCount: 1,
        message: null,
      };
    }
    if (byStatutory.length > 1) {
      return {
        employees: [],
        matchedBy: "AMBIGUOUS",
        ambiguous: true,
        matchCount: byStatutory.length,
        message: "Multiple employees match this identifier. Please enter the exact Employee ID.",
      };
    }
  }

  // Priority 5: Exact Full Name (normalized whitespace, case-insensitive)
  const targetName = normalizeName(q);
  if (targetName.length >= 2) {
    // Narrow down in SQL using first non-empty token prefix/word, then enforce exact normalized full-name match in code.
    const tokens = targetName.split(" ").filter(Boolean);
    const nameHint = `%${tokens.join("%")}%`;
    const candidates = await query<RawHit[]>(
      `${BASE_SELECT} WHERE ${whereSql} AND LOWER(e.fullName) LIKE ? LIMIT 50`,
      [...params, nameHint],
    );
    const exactMatches = candidates.filter((r) => normalizeName(r.fullName) === targetName);
    if (exactMatches.length === 1) {
      return {
        employees: [toHit(exactMatches[0], access)],
        matchedBy: "FULL_NAME",
        ambiguous: false,
        matchCount: 1,
        message: null,
      };
    }
    if (exactMatches.length > 1) {
      return {
        employees: [],
        matchedBy: "AMBIGUOUS",
        ambiguous: true,
        matchCount: exactMatches.length,
        message: `Multiple employees (${exactMatches.length}) share the exact name "${q}". Please enter Employee ID or Registered Mobile Number.`,
      };
    }
    if (candidates.length > 1) {
      return {
        employees: [],
        matchedBy: "AMBIGUOUS",
        ambiguous: true,
        matchCount: candidates.length,
        message: "Multiple employees have similar names. Enter the exact full name, Employee ID, or Mobile Number.",
      };
    }
  }

  return {
    employees: [],
    matchedBy: "NONE",
    ambiguous: false,
    matchCount: 0,
    message: "No Employee Found",
  };
}
