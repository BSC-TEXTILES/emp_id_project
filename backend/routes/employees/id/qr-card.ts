import { NextRequest } from "next/server";
import { requireSection } from "../../../lib/section-guard";
import { db } from "../../../lib/db";
import { requireApiUser, handler, HttpError, clientIp } from "../../../lib/http";
import { trackDownload } from "../../../lib/audit-trail/tracker";
import { assertEmployeeIdInScope } from "../../../lib/scope";
import { can } from "../../../lib/auth";
import { writeAudit } from "../../../lib/audit";
import { loadLogoPng } from "../../../lib/brand-server";
import { readEmployeePhoto } from "../../../lib/id-card/photo";
import { buildSide } from "../../../lib/id-card/artwork";
import { renderCardSvg } from "../../../lib/id-card/render-svg";
import { renderCardsPdf, type PdfLayout } from "../../../lib/id-card/render-pdf";
import { CARD_EMPLOYEE_INCLUDE, prepareCards, preparePhoto, safeFileName, toCardData, toPdfCards, type CardEmployeeRow } from "../../../lib/id-card/data";
import { getIdCardConfig } from "../../../lib/id-card/config";
import { assertPrintableBaseUrl, ensureActiveToken } from "../../../lib/id-card/tokens";

/**
 * GET /api/employees/:id/qr-card
 *   format=pdf (default) | svg
 *   side=both (default) | front | back
 *   layout=press (default: bleed, crop marks, non-printing die line) | card (exact 55×85 mm) | sheet (A4)
 *   mode=print | finished   (svg only)
 *   download=1              (attachment instead of inline)
 */

async function loadEmployee(id: number): Promise<CardEmployeeRow> {
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, "Employee not found");
  const employee = (await db.employee.findUnique({ where: { id }, include: CARD_EMPLOYEE_INCLUDE })) as CardEmployeeRow | null;
  if (!employee) throw new HttpError(404, "Employee not found");
  return employee;
}

async function svgPreview(req: NextRequest, employeeId: number): Promise<Response> {
  const user = await requireApiUser("qr.view");
  requireSection(user, "qr");
  await assertEmployeeIdInScope(user, employeeId);
  const employee = await loadEmployee(employeeId);
  const sp = req.nextUrl.searchParams;
  const side = sp.get("side") === "back" ? "back" : "front";
  const [config, logo, photo] = await Promise.all([
    getIdCardConfig(),
    side === "front" ? loadLogoPng() : Promise.resolve(null),
    side === "front" ? readEmployeePhoto(employee.id, employee.photoPath).then((raw) => preparePhoto(raw, 420)) : Promise.resolve(null),
  ]);
  const data = toCardData(employee, config, Boolean(photo));
  const svg = renderCardSvg(
    buildSide(data, side),
    {
      logo: logo ? `data:image/png;base64,${logo.toString("base64")}` : null,
      photo: photo ? `data:image/jpeg;base64,${photo.bytes.toString("base64")}` : null,
    },
    { mode: sp.get("mode") === "finished" ? "finished" : "print", guides: sp.get("guides") !== "0", title: `${employee.employeeCode} ${side}` },
  );
  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'",
    },
  });
}

async function cardImpl(req: NextRequest, routeCtx: { params: Promise<Record<string, string>> }): Promise<Response> {
  const { id } = await routeCtx.params;
  const employeeId = Number(id);
  const sp = req.nextUrl.searchParams;
  if (sp.get("format") === "svg") return svgPreview(req, employeeId);

  const user = await requireApiUser("qr.view");
  requireSection(user, "qr");
  if (!can(user, "qr.print")) throw new HttpError(403, "You do not have permission to print ID cards");
  await assertEmployeeIdInScope(user, employeeId);
  assertPrintableBaseUrl();

  let employee = await loadEmployee(employeeId);
  const ensured = await ensureActiveToken(employee.id, user.id, can(user, "qr.manage"));
  if (ensured.created) {
    await writeAudit({
      actorId: user.id,
      actorName: user.name,
      action: "QR_GENERATED",
      entity: "employee",
      entityId: employee.id,
      employeeCode: employee.employeeCode,
      details: `QR code generated for ${employee.employeeCode} while producing the ID card`,
      permission: "qr.manage",
      ip: clientIp(req),
    });
    employee = await loadEmployee(employeeId);
  }

  const side = sp.get("side") === "front" ? "front" : sp.get("side") === "back" ? "back" : "both";
  const layoutParam = sp.get("layout");
  const layout: PdfLayout = layoutParam === "card" || layoutParam === "sheet" ? layoutParam : "press";
  const { cards, logo } = await prepareCards([employee]);
  const pdf = await renderCardsPdf(toPdfCards(cards), {
    layout,
    sides: side,
    logoPng: logo,
    title: `BSC ID card - ${employee.employeeCode} ${employee.fullName}`,
  });

  const suffix = side === "front" ? "_Front" : side === "back" ? "_Back" : "";
  const disposition = sp.has("download") ? "attachment" : "inline";
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${disposition}; filename="BSC_${safeFileName(employee.employeeCode)}_${safeFileName(employee.fullName)}_ID_Card${suffix}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}

export const GET = handler(
  trackDownload(cardImpl, (req) => {
    const sp = req.nextUrl.searchParams;
    return {
      // On-screen SVG previews are not downloads.
      skip: sp.get("format") === "svg",
      kind: "ID_CARD",
      reportName: "employee-id-card",
      format: `pdf-${sp.get("layout") ?? "press"}-${sp.get("side") ?? "both"}`,
      employeeId: Number(req.nextUrl.pathname.split("/").at(-2)) || null,
      permission: "qr.print",
      deliveredEventType: sp.has("download") ? "ID_CARD_DOWNLOADED" : "ID_CARD_PRINTED",
    };
  }),
);
