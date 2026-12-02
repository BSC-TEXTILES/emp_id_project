/**
 * Section-level access inside the employee profile (client-safe).
 *
 * Each section is a module ("profile_<key>") with view/edit actions that grant
 * "employees.section.<key>.view|edit". Hidden sections are removed from the
 * data on the server (redactEmployee) before it reaches any page, API response
 * or export; edits to sections without edit access are discarded (keepLocked).
 *
 * Always visible with Employee Profile: view: Employee ID, full name, status.
 */

export type SectionKey =
  | "personal"
  | "photo"
  | "contact"
  | "address"
  | "family"
  | "employment"
  | "department"
  | "salary"
  | "documents"
  | "qr"
  | "history"
  | "additional"
  | "loans";

export type SectionDef = { key: SectionKey; label: string; description: string; fields: string[] };

export const SECTIONS: SectionDef[] = [
  { key: "personal", label: "Personal Information", description: "Date of birth, gender, blood group, marital status", fields: ["dateOfBirth", "gender", "bloodGroup", "maritalStatus"] },
  { key: "photo", label: "Employee Photograph", description: "Profile photograph", fields: ["photoPath", "photoUrl", "photos"] },
  {
    key: "contact",
    label: "Contact Information",
    description: "Mobile, email and emergency contact",
    fields: ["mobile", "altMobile", "email", "emergencyContactName", "emergencyContactPhone", "emergencyContactRelation"],
  },
  {
    key: "address",
    label: "Address",
    description: "Present and permanent address",
    fields: [
      "currentAddress", "permanentAddress", "state", "district", "pincode", "sameAsPermanent",
      "presentHouse", "presentStreet", "presentArea", "presentVillage", "presentCity", "presentDistrict", "presentState", "presentPincode", "presentCountry", "presentPlaceId",
      "permanentHouse", "permanentStreet", "permanentArea", "permanentVillage", "permanentCity", "permanentDistrict", "permanentState", "permanentPincode", "permanentCountry", "permanentPlaceId",
    ],
  },
  { key: "family", label: "Family Details", description: "Father / Husband name", fields: ["fatherName", "guardianRelation"] },
  {
    key: "employment",
    label: "Employment Details",
    description: "Designation, type, joining date, reporting manager, experience",
    fields: [
      "joiningDate", "workExperience", "designationId", "designation", "employmentTypeId", "employmentType",
      "reportingManagerId", "reportingManager", "previousCompany", "previousExperience", "totalExperience",
    ],
  },
  {
    key: "department",
    label: "Department & Location",
    description: "Store, floor, department, section and transfer history",
    fields: [
      "departmentId", "department", "sectionId", "section", "subsectionId", "subsection", "floorId", "floor",
      "locationId", "location", "assignedFloor", "departmentAssignment", "assignmentHistory",
    ],
  },
  {
    key: "salary",
    label: "Salary, Bank & Statutory",
    description: "Bank account, Aadhaar, PAN, UAN, PF and ESI",
    fields: [
      "bankName", "accountHolderName", "accountNumberEnc", "accountNumberMasked", "ifscCode", "branch",
      "aadhaarEnc", "aadhaarMasked", "panEnc", "panMasked", "uanNumber", "pfMemberId", "esicNumber",
      "bankDetail", "pfDetail", "esiDetail", "loans", "payslips",
      // plaintext inputs accepted by the edit API
      "accountNumber", "aadhaarNumber", "panNumber",
    ],
  },
  { key: "documents", label: "Documents", description: "Employee document library", fields: ["documents"] },
  { key: "qr", label: "QR Code & ID Card", description: "QR identity code and ID card", fields: ["qrTokens"] },
  { key: "history", label: "Employee History", description: "Activity log", fields: ["activityLogs"] },
  {
    key: "additional",
    label: "Qualifications & Additional Information",
    description: "Education, skills, certifications, notes",
    fields: ["highestQualification", "educationDetails", "skills", "certifications", "otherInformation"],
  },
  {
    key: "loans",
    label: "Loan Details",
    description: "Employee loans, EMI schedules, repayment history and loan statements",
    fields: ["loans", "loanInstallments", "loanRepayments", "loanDocuments"],
  },
];

export const SECTION_KEYS = SECTIONS.map((s) => s.key);
export const sectionPermission = (key: SectionKey, action: "view" | "edit") => `employees.section.${key}.${action}`;

/** Module entries for the permission registry (modules.ts). */
export const SECTION_MODULES = SECTIONS.map((s) => ({
  key: `profile_${s.key}`,
  label: `Profile: ${s.label}`,
  group: "Employee Profile Sections",
  description: s.description,
  actions: { view: [sectionPermission(s.key, "view")], edit: [sectionPermission(s.key, "edit")] },
}));

export type SectionAccess = { view: Set<SectionKey>; edit: Set<SectionKey> };

export function sectionAccess(user: { roleCode: string; permissions: string[] } | null): SectionAccess {
  if (user?.roleCode === "SUPER_ADMIN") return { view: new Set(SECTION_KEYS), edit: new Set(SECTION_KEYS) };
  const has = (k: string) => !!user?.permissions.includes(k);
  // Editing a section you cannot see is not allowed.
  const view = new Set(SECTION_KEYS.filter((k) => has(sectionPermission(k, "view"))));
  const edit = new Set(SECTION_KEYS.filter((k) => view.has(k) && has(sectionPermission(k, "edit"))));
  return { view, edit };
}

const FIELD_SECTION = new Map<string, SectionKey>(SECTIONS.flatMap((s) => s.fields.map((f) => [f, s.key] as const)));

export function sectionOfField(field: string): SectionKey | undefined {
  return FIELD_SECTION.get(field);
}

/**
 * Returns a copy of an employee object with the fields of hidden sections
 * emptied (lists become [], strings "", everything else null). The shape is
 * kept so existing pages render "—" instead of crashing.
 */
export function redactEmployee<T extends object>(employee: T, access: SectionAccess): T & { hiddenSections: SectionKey[] } {
  const hidden = SECTION_KEYS.filter((k) => !access.view.has(k));
  const out: Record<string, unknown> = { ...(employee as Record<string, unknown>) };
  for (const key of hidden) {
    for (const field of SECTIONS.find((s) => s.key === key)!.fields) {
      if (!(field in out)) continue;
      const v = out[field];
      out[field] = Array.isArray(v) ? [] : typeof v === "string" ? "" : typeof v === "boolean" ? false : null;
    }
  }
  return Object.assign(out, { hiddenSections: hidden }) as T & { hiddenSections: SectionKey[] };
}

/**
 * For an update payload: every field of a section the user may not edit is
 * replaced by the stored value (or removed), so a tampered request cannot
 * change it. Returns the locked fields that were present in the request.
 */
export function keepLocked(
  body: Record<string, unknown>,
  existing: Record<string, unknown>,
  access: SectionAccess,
): string[] {
  const locked: string[] = [];
  for (const [field, section] of FIELD_SECTION) {
    if (access.edit.has(section) || !(field in body)) continue;
    locked.push(field);
    const stored = existing[field];
    if (stored === undefined || stored === null) delete body[field];
    else body[field] = stored instanceof Date ? stored.toISOString().slice(0, 10) : stored;
  }
  return locked;
}

/**
 * Search clause for employee lists. Hidden sections are not searchable, so a
 * search cannot be used to discover a value the user may not see.
 */
export function employeeSearchOr(q: string, access: SectionAccess) {
  return [
    { employeeCode: { contains: q } },
    { fullName: { contains: q } },
    ...(access.view.has("family") ? [{ fatherName: { contains: q } }] : []),
    ...(access.view.has("contact") ? [{ mobile: { contains: q } }] : []),
  ];
}

/** Which list filters a user may apply (a filter on a hidden field would reveal it). */
export function allowedFilters(access: SectionAccess) {
  return { organisation: access.view.has("department"), employment: access.view.has("employment") };
}

/** Redacts every row of an employee list. */
export function redactRows<T extends object>(rows: T[], access: SectionAccess) {
  return rows.map((r) => redactEmployee(r, access));
}
