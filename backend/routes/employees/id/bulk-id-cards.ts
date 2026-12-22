import { NextRequest } from "next/server";
import { PassThrough } from "stream";
import { z } from "zod";
import { can } from "../../../lib/auth";
import { db } from "../../../lib/db";
import { requireApiUser, handler, HttpError, clientIp } from "../../../lib/http";
import { employeeWhereFor } from "../../../lib/scope";
import { writeAudit } from "../../../lib/audit";
import { createQrToken } from "../../../lib/qr";
import { filtersFromQuery, trackDownload } from "../../../lib/audit-trail/tracker";
import { findCardEmployees, prepareCards, safeFileName, toPdfCards, type CardEmployeeRow } from "../../../lib/id-card/data";
import { renderCardsPdf, type PdfLayout } from "../../../lib/id-card/render-pdf";
import { CURRENT_CARD_DESIGN_VERSION, LEGACY_CARD_DESIGN_VERSION, assertPrintableBaseUrl } from "../../../lib/id-card/tokens";
import { createZipArchive } from "../../../lib/exports/zip-archive";
import type { SessionUser } from "../../../lib/auth";

/**
 * Bulk ID card generation.
 *  GET  ?q&locationId&departmentId&sectionId&statusCode&format=pdf|zip&layout=sheet|press|card&side&regenerateQr=1
 *  POST { ids: number[], format, layout, side, regenerateQr? }  (selected employees)
 * PDF output is one combined print file; zip contains one press-ready PDF per employee.
 */

const MAX_CARDS = 1000;

const optionsSchema = z.object({
  format: z.enum(["pdf", "zip"]).default("pdf"),
  layout: z.enum(["sheet", "press", "card"]).default("sheet"),
  side: z.enum(["both", "front", "back"]).default("both"),
  regenerateQr: z.boolean().default(false),
});

const postSchema = optionsSchema.extend({
  ids: z.array(z.coerce.number().int().positive()).min(1, "Select at least one employee").max(MAX_CARDS, `Select at most ${MAX_CARDS} employees at a time`),
});

/**
 * Issues missing QR codes or replaces legacy/outdated QRs (when regenerateQr=true, QR managers only);
 * employees still without an active QR are skipped.
 */
async function withTokens(employees: CardEmployeeRow[], user: SessionUser, req: NextRequest, regenerateQr: boolean) {
  const ready: CardEmployeeRow[] = [];
  const skipped: string[] = [];
  let created = 0;
  let rotated = 0;
  const canManage = can(user, "qr.manage");

  for (const e of employees) {
    const existing = e.qrTokens[0] as { token: string; cardDesignVersion?: string | null } | undefined;
    const isLegacy = existing && (existing.cardDesignVersion ?? LEGACY_CARD_DESIGN_VERSION) !== CURRENT_CARD_DESIGN_VERSION;

    if (existing && !regenerateQr && !isLegacy) {
      ready.push(e);
    } else if (canManage) {
      const token = await createQrToken(e.id, user.id, db, {
        revokeReason: existing ? "MIGRATED_NEW_ID_CARD" : "REPLACED",
        cardDesignVersion: CURRENT_CARD_DESIGN_VERSION,
      });
      if (existing) rotated++;
      else created++;
      ready.push({ ...e, qrTokens: [{ token: token.token }] });
    } else if (existing) {
      ready.push(e);
    } else {
      skipped.push(e.employeeCode);
    }
  }
  if (created > 0 || rotated > 0) {
    await writeAudit({
      actorId: user.id,
      actorName: user.name,
      action: rotated > 0 ? "ID_CARD_QR_MIGRATED_BULK" : "QR_BULK_GENERATED",
      entity: "employee",
      details: `${created} new QR code(s) generated and ${rotated} legacy/existing QR code(s) replaced during bulk ID card generation`,
      permission: "qr.manage",
      ip: clientIp(req),
    });
  }
  return { ready, skipped };
}

async function generate(req: NextRequest, user: SessionUser, employees: CardEmployeeRow[], opts: z.infer<typeof optionsSchema>): Promise<Response> {
  if (employees.length === 0) throw new HttpError(404, "No employees found matching the criteria");
  assertPrintableBaseUrl();
  const { ready, skipped } = await withTokens(employees, user, req, opts.regenerateQr);
  if (ready.length === 0) {
    throw new HttpError(409, "None of the selected employees has an active QR code. Ask an administrator with QR management access to generate them.");
  }
  const { cards, logo } = await prepareCards(ready);
  const pdfCards = toPdfCards(cards);
  const stamp = new Date().toISOString().slice(0, 10);
  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
    "X-Cards-Generated": String(ready.length),
    "X-Cards-Skipped": String(skipped.length),
  };
  if (skipped.length) headers["X-Cards-Skipped-Codes"] = skipped.slice(0, 50).join(",");

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "ID_CARD_BULK_GENERATED",
    entity: "id_card",
    details: `${ready.length} ID card(s) generated (${opts.format}, ${opts.layout}, ${opts.side})${skipped.length ? `; ${skipped.length} skipped without QR` : ""}`,
    permission: "qr.print",
    ip: clientIp(req),
  });

  if (opts.format === "pdf") {
    const pdf = await renderCardsPdf(pdfCards, { layout: opts.layout as PdfLayout, sides: opts.side, logoPng: logo, title: `BSC ID cards (${ready.length})` });
    return new Response(new Uint8Array(pdf), {
      headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="BSC_ID_Cards_${stamp}_${ready.length}.pdf"` },
    });
  }

  const archive = await createZipArchive(6);
  const stream = new PassThrough();
  archive.pipe(stream);
  for (let i = 0; i < pdfCards.length; i++) {
    const e = cards[i].employee;
    const pdf = await renderCardsPdf([pdfCards[i]], { layout: opts.layout === "sheet" ? "press" : (opts.layout as PdfLayout), sides: opts.side, logoPng: logo });
    archive.append(Buffer.from(pdf), { name: `BSC_${safeFileName(e.employeeCode)}_${safeFileName(e.fullName)}_ID_Card.pdf` });
  }
  void archive.finalize();
  return new Response(stream as unknown as ReadableStream, {
    headers: { ...headers, "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="BSC_ID_Cards_${stamp}.zip"` },
  });
}

async function requirePrinter(): Promise<SessionUser> {
  const user = await requireApiUser("qr.view");
  if (!can(user, "qr.print")) throw new HttpError(403, "You do not have permission to print ID cards");
  return user;
}

async function bulkByFilters(req: NextRequest): Promise<Response> {
  const user = await requirePrinter();
  const p = req.nextUrl.searchParams;
  const opts = optionsSchema.parse({
    format: p.get("format") ?? undefined,
    layout: p.get("layout") ?? undefined,
    side: p.get("side") ?? undefined,
    regenerateQr: p.get("regenerateQr") === "1" || p.get("regenerateQr") === "true",
  });
  // Scope and filters are separate AND branches so a filter can never widen the user's data scope.
  const filters: Record<string, unknown> = {};
  const q = p.get("q")?.trim();
  if (p.get("departmentId")) filters.departmentId = Number(p.get("departmentId"));
  if (p.get("sectionId")) filters.sectionId = Number(p.get("sectionId"));
  if (p.get("locationId")) filters.locationId = Number(p.get("locationId"));
  if (p.get("statusCode")) filters.statusCode = p.get("statusCode");
  if (q) filters.OR = [{ employeeCode: { contains: q } }, { fullName: { contains: q } }];
  const where = { AND: [employeeWhereFor(user), filters] };
  const total = await db.employee.count({ where });
  if (total > MAX_CARDS) throw new HttpError(422, `${total} employees match. Narrow the filters to at most ${MAX_CARDS} cards per batch.`);
  return generate(req, user, await findCardEmployees(where, MAX_CARDS), opts);
}

async function bulkBySelection(req: NextRequest): Promise<Response> {
  const user = await requirePrinter();
  const body = postSchema.parse(await req.json().catch(() => ({})));
  // Out-of-scope ids are silently excluded (they look like they do not exist).
  const where = { AND: [employeeWhereFor(user), { id: { in: [...new Set(body.ids)] } }] };
  return generate(req, user, await findCardEmployees(where, MAX_CARDS), body);
}

const describe = (req: NextRequest) => ({
  kind: "EXPORT" as const,
  reportName: "bulk-id-cards",
  format: `${req.nextUrl.searchParams.get("format") ?? "pdf"}`,
  filters: filtersFromQuery(req, ["format"]),
  permission: "qr.print",
});

export const GET = handler(trackDownload((req) => bulkByFilters(req), describe));
export const POST = handler(trackDownload((req) => bulkBySelection(req), describe));
