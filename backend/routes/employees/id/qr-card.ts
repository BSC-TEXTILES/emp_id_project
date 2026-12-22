import { NextRequest } from "next/server";
import { requireSection } from "../../../lib/section-guard";
import { db } from "../../../lib/db";
import { requireApiUser, handler, json, HttpError, clientIp } from "../../../lib/http";
import { trackDownload } from "../../../lib/audit-trail/tracker";
import { assertEmployeeIdInScope } from "../../../lib/scope";
import { can } from "../../../lib/auth";
import { writeAudit } from "../../../lib/audit";
import { loadLogoPng } from "../../../lib/brand-server";
import { readEmployeePhoto } from "../../../lib/id-card/photo";
import { BLEED_H, BLEED_W, CARD, buildSide } from "../../../lib/id-card/artwork";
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

async function requireCardViewerOrSelf(employeeId: number) {
  const user = await requireApiUser();
  if (can(user, "qr.view")) {
    requireSection(user, "qr");
    await assertEmployeeIdInScope(user, employeeId);
    return user;
  }
  if (can(user, "security.scan") || can(user, "security.view") || can(user, "attendance.scan") || can(user, "scan.use")) {
    await assertEmployeeIdInScope(user, employeeId);
    return user;
  }
  if (can(user, "employee.self_service") && user.employeeId === employeeId) {
    return user;
  }
  throw new HttpError(403, "You do not have permission to view this ID card");
}

async function svgPreview(req: NextRequest, employeeId: number): Promise<Response> {
  await requireCardViewerOrSelf(employeeId);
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

async function cardActionsPreview(req: NextRequest, employeeId: number): Promise<Response> {
  await requireCardViewerOrSelf(employeeId);
  const employee = await loadEmployee(employeeId);
  const config = await getIdCardConfig();
  const data = toCardData(employee, config, Boolean(employee.photoPath));
  const sp = req.nextUrl.searchParams;
  const side = sp.get("side") === "front" ? "front" : "back";
  const mode = sp.get("mode") === "finished" ? "finished" : "print";
  const vx = mode === "finished" ? CARD.bleed : 0;
  const vy = mode === "finished" ? CARD.bleed : 0;
  const vw = mode === "finished" ? CARD.trimW : BLEED_W;
  const vh = mode === "finished" ? CARD.trimH : BLEED_H;
  const ops = buildSide(data, side);
  const actions = ops
    .filter((op): op is Extract<(typeof ops)[number], { t: "actionIcon" }> => op.t === "actionIcon")
    .map((op) => ({
      kind: op.kind,
      label: op.label,
      url: op.url,
      leftPct: ((op.cx - op.r - vx) / vw) * 100,
      topPct: ((op.cy - op.r - vy) / vh) * 100,
      widthPct: ((op.r * 2) / vw) * 100,
      heightPct: ((op.r * 2) / vh) * 100,
    }));
  return json({ actions });
}

async function cardImpl(req: NextRequest, routeCtx: { params: Promise<Record<string, string>> }): Promise<Response> {
  const { id } = await routeCtx.params;
  const employeeId = Number(id);
  const sp = req.nextUrl.searchParams;
  if (sp.get("format") === "svg") return svgPreview(req, employeeId);
  if (sp.get("format") === "actions") return cardActionsPreview(req, employeeId);

  const user = await requireApiUser();
  const isSelf = can(user, "employee.self_service") && user.employeeId === employeeId;
  if (!isSelf) {
    if (!can(user, "qr.view")) throw new HttpError(403, "Forbidden");
    requireSection(user, "qr");
    if (!can(user, "qr.print")) throw new HttpError(403, "You do not have permission to print ID cards");
    await assertEmployeeIdInScope(user, employeeId);
  }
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
      skip: sp.get("format") === "svg" || sp.get("format") === "actions",
      kind: "ID_CARD",
      reportName: "employee-id-card",
      format: `pdf-${sp.get("layout") ?? "press"}-${sp.get("side") ?? "both"}`,
      employeeId: Number(req.nextUrl.pathname.split("/").at(-2)) || null,
      permission: "qr.print",
      deliveredEventType: sp.has("download") ? "ID_CARD_DOWNLOADED" : "ID_CARD_PRINTED",
    };
  }),
);
