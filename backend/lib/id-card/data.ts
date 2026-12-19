import { db } from "../db";
import { loadLogoPng } from "../brand-server";
import { readEmployeePhoto } from "./photo";
import { buildBack, buildFront, type CardData } from "./artwork";
import { cardActionLinksFromConfig, displayWebsite, getIdCardConfig, type IdCardConfig } from "./config";
import { profileUrl } from "./tokens";
import { fullStoreAddress } from "./stores";
import type { PdfCard } from "./render-pdf";
import { sortByNaturalAsc } from "../sort";

/**
 * Loads everything one ID card needs from MySQL (employee, designation, store,
 * active QR token, company settings) plus the photograph prepared for print.
 */

export const CARD_EMPLOYEE_INCLUDE = {
  designation: true,
  department: true,
  section: true,
  employmentType: true,
  location: true,
  qrTokens: { where: { isActive: true }, orderBy: { createdAt: "desc" as const }, take: 1 },
};

export type CardEmployeeRow = {
  id: number;
  employeeCode: string;
  fullName: string;
  photoPath: string | null;
  bloodGroup: string | null;
  emergencyContactPhone: string | null;
  statusCode: string;
  locationId: number | null;
  departmentId: number | null;
  designation: { name: string } | null;
  department: { name: string } | null;
  location: { code: string; name: string; address: string | null; pincode?: string | null; phone: string | null } | null;
  qrTokens: Array<{ token: string }>;
};

/** Photo cropped to a square (face-aware) at print resolution: 640 px ≈ 560 dpi across the 28.7 mm circle. */
export async function preparePhoto(raw: Buffer | null, sizePx = 640): Promise<{ bytes: Buffer; kind: "jpeg" } | null> {
  if (!raw || raw.length < 100) return null;
  try {
    const { default: sharp } = await import("sharp");
    const bytes = await sharp(raw, { failOn: "none" })
      .rotate()
      .resize(sizePx, sizePx, { fit: "cover", position: sharp.strategy.attention })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer();
    return { bytes, kind: "jpeg" };
  } catch {
    return null;
  }
}

export function toCardData(employee: CardEmployeeRow, config: IdCardConfig, hasPhoto: boolean): CardData {
  const store = employee.location;
  const useStore = config.card.returnMode === "store" && store && (store.address ?? "").trim().length > 0;
  const returnLines = useStore
    ? [fullStoreAddress(store!)]
    : config.card.returnAddress.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const token = employee.qrTokens[0]?.token ?? null;
  return {
    employeeCode: employee.employeeCode,
    fullName: employee.fullName,
    designation: employee.designation?.name || employee.department?.name || "",
    bloodGroup: employee.bloodGroup ?? "",
    emergencyPhone: employee.emergencyContactPhone ?? "",
    profileUrl: token ? profileUrl(token) : null,
    hasPhoto,
    returnAddress: {
      name: config.card.returnName,
      lines: returnLines,
      phone: useStore ? (store!.phone ?? config.card.returnPhone) : config.card.returnPhone,
    },
    website: displayWebsite(config.company.website),
    socialActions: cardActionLinksFromConfig(config.actions),
  };
}

export type PreparedCard = {
  employee: CardEmployeeRow;
  data: CardData;
  photo: { bytes: Buffer; kind: "jpeg" } | null;
};

export async function prepareCards(employees: CardEmployeeRow[]): Promise<{ cards: PreparedCard[]; config: IdCardConfig; logo: Buffer | null }> {
  const [config, logo] = await Promise.all([getIdCardConfig(), loadLogoPng()]);
  const cards: PreparedCard[] = [];
  // Small batches keep memory flat for large bulk runs.
  for (let i = 0; i < employees.length; i += 8) {
    const batch = employees.slice(i, i + 8);
    const photos = await Promise.all(batch.map(async (e) => preparePhoto(await readEmployeePhoto(e.id, e.photoPath))));
    batch.forEach((employee, j) => {
      cards.push({ employee, photo: photos[j], data: toCardData(employee, config, Boolean(photos[j])) });
    });
  }
  return { cards, config, logo };
}

export function toPdfCards(cards: PreparedCard[]): PdfCard[] {
  return cards.map((c) => ({
    label: `${c.employee.employeeCode} ${c.employee.fullName}`,
    front: buildFront(c.data),
    back: buildBack(c.data),
    photo: c.photo,
  }));
}

export async function findCardEmployees(where: Record<string, unknown>, take = 500): Promise<CardEmployeeRow[]> {
  const rows = (await db.employee.findMany({
    where,
    include: CARD_EMPLOYEE_INCLUDE,
    orderBy: { employeeCode: "asc" },
    take,
  })) as CardEmployeeRow[];
  return sortByNaturalAsc(rows, (r) => r.employeeCode);
}

export function safeFileName(value: string): string {
  return value.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "employee";
}

/**
 * Print-ready card PDF for one employee using the current artwork and active QR.
 * Returns null when the employee does not exist or has no active QR token.
 */
export async function renderEmployeeCardPdf(
  employeeId: number,
  options: { layout?: "press" | "card" | "sheet"; sides?: "both" | "front" | "back" } = {},
): Promise<Uint8Array | null> {
  const rows = await findCardEmployees({ id: employeeId }, 1);
  if (rows.length === 0 || rows[0].qrTokens.length === 0) return null;
  const { renderCardsPdf } = await import("./render-pdf");
  const { cards, logo } = await prepareCards(rows);
  return renderCardsPdf(toPdfCards(cards), {
    layout: options.layout ?? "press",
    sides: options.sides ?? "both",
    logoPng: logo,
    title: `BSC ID card - ${rows[0].employeeCode} ${rows[0].fullName}`,
  });
}
