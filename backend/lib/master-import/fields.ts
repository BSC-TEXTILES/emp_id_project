/**
 * Employee master-data import: column recognition, value normalisation and
 * validation. Pure functions (no database) so every rule is unit tested.
 *
 * Matching rule: Employee ID is the only identifier. A row without one is
 * flagged for manual verification; rows are never matched by similar names.
 */

export type FieldKey =
  | "employeeCode"
  | "fullName"
  | "fatherName"
  | "dateOfBirth"
  | "joiningDate"
  | "mobile"
  | "email"
  | "designation"
  | "department"
  | "location"
  | "permanentAddress"
  | "bankAccountNumber"
  | "ifscCode"
  | "bankName"
  | "pfMemberId"
  | "uanNumber"
  | "esicNumber"
  | "employeePf"
  | "employerPf"
  | "esiContribution"
  | "grossSalary"
  | "basicPay"
  | "netSalary";

export type FieldDef = { key: FieldKey; label: string; aliases: string[]; group: "personal" | "job" | "bank" | "pf" | "esi" | "salary"; sensitive?: boolean };

export const FIELDS: FieldDef[] = [
  { key: "employeeCode", label: "Employee ID", group: "personal", aliases: ["employee id", "emp id", "employee code", "emp code", "employeecode", "empid", "employee no", "emp no", "staff id", "id"] },
  { key: "fullName", label: "Employee Name", group: "personal", sensitive: true, aliases: ["employee name", "name", "full name", "emp name", "fullname"] },
  { key: "fatherName", label: "Father's / Husband's Name", group: "personal", aliases: ["father's/husband's name", "father/husband name", "father / husband name", "father's name", "father name", "husband name", "fathers name", "guardian name", "father or husband name"] },
  { key: "dateOfBirth", label: "Date of Birth", group: "personal", sensitive: true, aliases: ["date of birth", "dob", "birth date", "d.o.b"] },
  { key: "joiningDate", label: "Date of Joining", group: "job", aliases: ["date of joining", "doj", "joining date", "d.o.j", "join date"] },
  { key: "mobile", label: "Mobile Number", group: "personal", aliases: ["mobile number", "mobile", "mobile no", "phone", "phone number", "contact number", "contact no"] },
  { key: "email", label: "Email Address", group: "personal", aliases: ["email address", "email", "email id", "e-mail", "mail id"] },
  { key: "designation", label: "Designation", group: "job", aliases: ["designation", "role", "position"] },
  { key: "department", label: "Department", group: "job", aliases: ["department", "dept", "department name"] },
  { key: "location", label: "Store Location", group: "job", aliases: ["store location", "store", "location", "showroom", "branch store", "work location"] },
  { key: "permanentAddress", label: "Permanent Address", group: "personal", aliases: ["permanent address", "address", "residential address"] },
  { key: "bankAccountNumber", label: "Bank Account Number", group: "bank", sensitive: true, aliases: ["bank account number", "bank account", "account number", "account no", "a/c no", "a/c number", "bank a/c no", "acc no"] },
  { key: "ifscCode", label: "IFSC Code", group: "bank", sensitive: true, aliases: ["ifsc code", "ifsc", "bank ifsc"] },
  { key: "bankName", label: "Bank Name", group: "bank", aliases: ["bank name", "bank"] },
  { key: "pfMemberId", label: "PF Account Number", group: "pf", aliases: ["pf account number", "pf account no", "pf number", "pf no", "pf member id", "pf a/c no", "epf number"] },
  { key: "uanNumber", label: "UAN Number", group: "pf", aliases: ["uan number", "uan", "uan no"] },
  { key: "esicNumber", label: "ESI Number", group: "esi", aliases: ["esi number", "esic number", "esi no", "esic no", "esi ip number", "ip number", "esic ip no"] },
  { key: "employeePf", label: "Employee PF Contribution", group: "pf", aliases: ["employee pf contribution", "employee pf", "emp pf", "pf employee share", "employee pf share"] },
  { key: "employerPf", label: "Employer PF Contribution", group: "pf", aliases: ["employer pf contribution", "employer pf", "pf employer share", "employer pf share"] },
  { key: "esiContribution", label: "ESI Contribution", group: "esi", aliases: ["esi contribution", "employee esi contribution", "employee esi", "esi employee share"] },
  { key: "grossSalary", label: "Gross Salary", group: "salary", sensitive: true, aliases: ["gross salary", "gross", "monthly salary", "salary", "gross pay", "monthly gross"] },
  { key: "basicPay", label: "Basic Pay", group: "salary", aliases: ["basic pay", "basic", "basic salary"] },
  { key: "netSalary", label: "Net Salary", group: "salary", aliases: ["net salary", "net pay", "take home"] },
];

export const FIELD_MAP = new Map(FIELDS.map((f) => [f.key, f]));

export function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[_.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Maps spreadsheet headers to fields. The first header that matches a field wins. */
export function mapColumns(headers: string[]): { map: Partial<Record<FieldKey, number>>; unmapped: string[] } {
  const map: Partial<Record<FieldKey, number>> = {};
  const unmapped: string[] = [];
  headers.forEach((header, index) => {
    const h = normalizeHeader(String(header ?? ""));
    if (!h) return;
    const field = FIELDS.find((f) => map[f.key] === undefined && (f.aliases.includes(h) || normalizeHeader(f.label) === h));
    if (field) map[field.key] = index;
    else unmapped.push(String(header));
  });
  return { map, unmapped };
}

export type Issue = { field: FieldKey | "row"; severity: "error" | "warning"; message: string };

export type NormalizedRow = Partial<Record<FieldKey, string>>;

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** Accepts Excel dates, serial numbers, dd-mm-yyyy, dd/mm/yyyy, dd.mm.yyyy and yyyy-mm-dd. Returns yyyy-mm-dd or null. */
export function parseDateValue(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : iso(value);
  const s = String(value).trim();
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    // Excel serial date (days since 1899-12-30).
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86_400_000);
    return iso(d);
  }
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) {
    let year = Number(m[3]);
    if (year < 100) year += year > 30 ? 1900 : 2000;
    // Indian convention: day first.
    return validYmd(year, Number(m[2]), Number(m[1]));
  }
  m = s.match(/^(\d{1,2})[- ]([A-Za-z]{3,9})[- ](\d{2,4})$/);
  if (m) {
    const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    let year = Number(m[3]);
    if (year < 100) year += year > 30 ? 1900 : 2000;
    return month ? validYmd(year, month, Number(m[1])) : null;
  }
  return null;
}

function validYmd(y: number, mo: number, d: number): string | null {
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return iso(date);
}

export function normalizeMobile(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

/** Parses "₹1,800.50", "1800", "12%" → { value, percent }. */
export function parseAmount(value: string): { value: number; percent: boolean } | null {
  const s = value.replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "");
  const percent = s.endsWith("%");
  const n = Number(percent ? s.slice(0, -1) : s);
  if (!Number.isFinite(n) || n < 0) return null;
  return { value: Math.round(n * 100) / 100, percent };
}

/** Cell value from ExcelJS or CSV into a trimmed string ("" for blank). */
export function cellToString(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) return iso(value);
  if (typeof value === "object") {
    const v = value as { text?: unknown; result?: unknown; richText?: { text: string }[] };
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join("").trim();
    if (v.result !== undefined) return cellToString(v.result);
    if (v.text !== undefined) return cellToString(v.text);
    return "";
  }
  if (typeof value === "number") {
    // Long numeric IDs (account numbers, UAN) must not turn into 1.23E+11.
    return Number.isInteger(value) ? value.toFixed(0) : String(value);
  }
  return String(value).trim();
}

/** Normalises the raw cells of one row and reports format problems. Blank cells stay absent. */
export function normalizeRow(raw: Partial<Record<FieldKey, unknown>>, today = new Date()): { values: NormalizedRow; issues: Issue[] } {
  const values: NormalizedRow = {};
  const issues: Issue[] = [];
  const err = (field: FieldKey, message: string) => issues.push({ field, severity: "error", message });

  for (const f of FIELDS) {
    const rawValue = raw[f.key];
    const isDateCell = rawValue instanceof Date;
    const s = cellToString(rawValue);
    if (!s) continue;
    switch (f.key) {
      case "employeeCode": {
        const code = s.toUpperCase().replace(/\s+/g, "");
        if (!/^[A-Z0-9][A-Z0-9_\-/]{0,29}$/.test(code)) err(f.key, `"${s}" is not a valid Employee ID`);
        values.employeeCode = code;
        break;
      }
      case "fullName":
      case "fatherName": {
        const name = s.replace(/\s+/g, " ");
        if (name.length < 2 || name.length > 120) err(f.key, `${f.label} must be 2–120 characters`);
        else if (/\d/.test(name)) err(f.key, `${f.label} must not contain digits`);
        values[f.key] = name;
        break;
      }
      case "dateOfBirth":
      case "joiningDate": {
        const d = parseDateValue(isDateCell ? rawValue : s);
        if (!d) {
          err(f.key, `"${s}" is not a valid date (use DD-MM-YYYY)`);
          break;
        }
        const year = Number(d.slice(0, 4));
        const t = today.getUTCFullYear();
        if (f.key === "dateOfBirth" && (t - year < 14 || t - year > 100)) err(f.key, `Date of birth ${d} gives an impossible age`);
        if (f.key === "joiningDate" && (year < 1950 || new Date(d).getTime() > today.getTime() + 366 * 86_400_000)) err(f.key, `Joining date ${d} is out of range`);
        values[f.key] = d;
        break;
      }
      case "mobile": {
        const m = normalizeMobile(s);
        if (!/^[6-9]\d{9}$/.test(m)) err(f.key, `"${s}" is not a valid 10-digit mobile number`);
        values.mobile = m;
        break;
      }
      case "email": {
        const e = s.toLowerCase();
        if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e) || e.length > 160) err(f.key, `"${s}" is not a valid email address`);
        values.email = e;
        break;
      }
      case "bankAccountNumber": {
        const acc = s.replace(/[\s-]/g, "");
        if (!/^\d{6,20}$/.test(acc)) err(f.key, "Bank account number must be 6–20 digits");
        values.bankAccountNumber = acc;
        break;
      }
      case "ifscCode": {
        const ifsc = s.toUpperCase().replace(/\s/g, "");
        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) err(f.key, `"${s}" is not a valid IFSC code`);
        values.ifscCode = ifsc;
        break;
      }
      case "uanNumber": {
        const uan = s.replace(/\s/g, "");
        if (!/^\d{12}$/.test(uan)) err(f.key, "UAN must be 12 digits");
        values.uanNumber = uan;
        break;
      }
      case "esicNumber": {
        const esi = s.replace(/[\s-]/g, "");
        if (!/^\d{10,17}$/.test(esi)) err(f.key, "ESI number must be 10–17 digits");
        values.esicNumber = esi;
        break;
      }
      case "pfMemberId": {
        const pf = s.toUpperCase().replace(/\s/g, "");
        if (!/^[A-Z0-9/]{5,40}$/.test(pf)) err(f.key, `"${s}" is not a valid PF account number`);
        values.pfMemberId = pf;
        break;
      }
      case "employeePf":
      case "employerPf":
      case "esiContribution":
      case "grossSalary":
      case "basicPay":
      case "netSalary": {
        const amount = parseAmount(s);
        if (!amount) {
          err(f.key, `"${s}" is not a valid amount`);
          break;
        }
        if (amount.percent && !["employeePf", "employerPf", "esiContribution"].includes(f.key)) {
          err(f.key, `${f.label} must be an amount, not a percentage`);
          break;
        }
        if (amount.percent && amount.value > 30) err(f.key, `${f.label} rate ${amount.value}% is too high`);
        if (!amount.percent && amount.value > 10_000_000) err(f.key, `${f.label} is too large`);
        values[f.key] = amount.percent ? `${amount.value}%` : String(amount.value);
        break;
      }
      default:
        values[f.key] = s.replace(/\s+/g, " ").slice(0, 500);
    }
  }
  return { values, issues };
}

/** Masks values that must never be shown in full in previews or audit logs. */
export function maskValue(field: FieldKey, value: string | null | undefined): string {
  if (!value) return "—";
  if (field === "bankAccountNumber") return value.length > 4 ? `${"•".repeat(Math.min(8, value.length - 4))}${value.slice(-4)}` : "••••";
  return value;
}

/** Fields whose change, or first-time entry, needs explicit approval before commit. */
export const APPROVAL_FIELDS: FieldKey[] = ["fullName", "dateOfBirth", "bankAccountNumber", "ifscCode", "grossSalary", "basicPay", "netSalary"];

export type CategoryInput = {
  hasCode: boolean;
  duplicateInFile: boolean;
  existsInDb: boolean;
  inScope: boolean;
  errorCount: number;
  changeCount: number;
};

export type Category = "MATCHED" | "UNCHANGED" | "NEW" | "MISSING_ID" | "DUPLICATE" | "INVALID";

/** Order matters: an ID problem outranks data problems, which outrank change detection. */
export function categorize(input: CategoryInput): Category {
  if (!input.hasCode) return "MISSING_ID";
  if (input.duplicateInFile) return "DUPLICATE";
  if (input.existsInDb && !input.inScope) return "INVALID";
  if (input.errorCount > 0) return "INVALID";
  if (!input.existsInDb) return "NEW";
  return input.changeCount > 0 ? "MATCHED" : "UNCHANGED";
}

/** Required to create a pending registration for an employee not yet in the database. */
export const NEW_EMPLOYEE_REQUIRED: FieldKey[] = ["fullName", "fatherName", "mobile", "permanentAddress"];
