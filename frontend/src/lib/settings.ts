import { prisma } from "./db";

export type AppSettings = {
  companyName: string;
  companyTagline: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  employeeIdPrefix: string;
  employeeIdPadding: number;
};

const DEFAULTS: AppSettings = {
  companyName: "BSC Textiles",
  companyTagline: "Employee Management & Digital Records",
  companyAddress: "BSC Textiles, Hubballi, Karnataka",
  companyPhone: "",
  companyEmail: "hr@bsctextiles.com",
  employeeIdPrefix: "BSC",
  employeeIdPadding: 4,
};

export async function getSettings(): Promise<AppSettings> {
  try {
    const rows = await prisma.systemSetting.findMany();
    const map = new Map(rows.map((r) => [r.key, r.value ?? ""]));
    return {
      companyName: map.get("company_name") || DEFAULTS.companyName,
      companyTagline: map.get("company_tagline") || DEFAULTS.companyTagline,
      companyAddress: map.get("company_address") || DEFAULTS.companyAddress,
      companyPhone: map.get("company_phone") || DEFAULTS.companyPhone,
      companyEmail: map.get("company_email") || DEFAULTS.companyEmail,
      employeeIdPrefix: (map.get("employee_id_prefix") || DEFAULTS.employeeIdPrefix).toUpperCase(),
      employeeIdPadding: Math.min(8, Math.max(1, Number(map.get("employee_id_padding")) || 4)),
    };
  } catch {
    return DEFAULTS;
  }
}
