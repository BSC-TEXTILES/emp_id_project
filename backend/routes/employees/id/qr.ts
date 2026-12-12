import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSection } from "../../../lib/section-guard";
import { db } from "../../../lib/db";
import { requireApiUser, handler, json, HttpError, clientIp, parseJson } from "../../../lib/http";
import { assertEmployeeIdInScope } from "../../../lib/scope";
import { can } from "../../../lib/auth";
import { createQrToken, generateQrPng } from "../../../lib/qr";
import { logActivity, writeAudit } from "../../../lib/audit";
import { getQrStatus, profileUrl, reactivateQr, revokeQr } from "../../../lib/id-card/tokens";

async function loadEmployee(id: number) {
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, "Employee not found");
  const employee = await db.employee.findUnique({
    where: { id },
    select: { id: true, employeeCode: true, fullName: true, locationId: true },
  });
  if (!employee) throw new HttpError(404, "Employee not found");
  return employee as { id: number; employeeCode: string; fullName: string; locationId: number | null };
}

async function audit(
  req: NextRequest,
  user: { id: number; name: string },
  employee: { id: number; employeeCode: string },
  action: "QR_REGENERATED" | "QR_REVOKED" | "QR_REACTIVATED" | "QR_GENERATED",
  details: string,
) {
  await Promise.all([
    logActivity({ employeeId: employee.id, actorId: user.id, action, details }),
    writeAudit({
      actorId: user.id,
      actorName: user.name,
      action,
      entity: "employee",
      entityId: employee.id,
      employeeCode: employee.employeeCode,
      details,
      permission: "qr.manage",
      ip: clientIp(req),
    }),
  ]);
}

/**
 * GET  → QR PNG (default) or ?format=json for status, profile URL and scan statistics.
 * POST → issue a new QR (replaces the current one; earlier prints stop working).
 * PATCH {action:"reactivate"} → restore the most recently revoked QR.
 * DELETE {reason?} → revoke the active QR.
 */
export const GET = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("qr.view");
  requireSection(user, "qr");
  const { id } = await ctx.params;
  const employee = await loadEmployee(Number(id));
  await assertEmployeeIdInScope(user, employee.id);

  if (req.nextUrl.searchParams.get("format") === "json") {
    const status = await getQrStatus(employee.id);
    // The profile URL contains the access token: only QR managers see it.
    return json({ ...status, url: can(user, "qr.manage") || can(user, "qr.print") ? status.url : null });
  }

  const active = (await db.employeeQrToken.findFirst({ where: { employeeId: employee.id, isActive: true } })) as { token: string } | null;
  let tokenValue = active?.token ?? null;
  if (!tokenValue) {
    if (!can(user, "qr.manage")) throw new HttpError(404, "No active QR code for this employee");
    tokenValue = (await createQrToken(employee.id, user.id)).token as string;
    await audit(req, user, employee, "QR_GENERATED", "QR code generated");
  }

  const png = await generateQrPng(profileUrl(tokenValue), 512);
  const headers = new Headers({ "Content-Type": "image/png", "Cache-Control": "private, no-store" });
  if (req.nextUrl.searchParams.has("download")) {
    const safeName = employee.fullName.replace(/[^a-zA-Z0-9]/g, "_");
    headers.set("Content-Disposition", `attachment; filename="BSC_${employee.employeeCode}_${safeName}_QR.png"`);
  }
  return new Response(new Uint8Array(png), { headers });
});

export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("qr.manage");
  const { id } = await ctx.params;
  const employee = await loadEmployee(Number(id));
  await assertEmployeeIdInScope(user, employee.id);

  const hadActive = Boolean(await db.employeeQrToken.findFirst({ where: { employeeId: employee.id, isActive: true }, select: { id: true } }));
  const token = await createQrToken(employee.id, user.id);
  await audit(
    req,
    user,
    employee,
    hadActive ? "QR_REGENERATED" : "QR_GENERATED",
    hadActive ? "New QR code issued; the previous QR code no longer works" : "QR code generated",
  );
  return json({ ok: true, token: token.token, url: profileUrl(token.token), status: await getQrStatus(employee.id) });
});

const patchSchema = z.object({ action: z.literal("reactivate") });

export const PATCH = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("qr.manage");
  const { id } = await ctx.params;
  const employee = await loadEmployee(Number(id));
  await assertEmployeeIdInScope(user, employee.id);
  patchSchema.parse(await parseJson(req));

  await reactivateQr(employee.id);
  await audit(req, user, employee, "QR_REACTIVATED", "QR code reactivated; printed cards work again");
  return json({ ok: true, status: await getQrStatus(employee.id) });
});

const deleteSchema = z.object({ reason: z.string().trim().max(255).optional() });

export const DELETE = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("qr.manage");
  const { id } = await ctx.params;
  const employee = await loadEmployee(Number(id));
  await assertEmployeeIdInScope(user, employee.id);
  let reason: string | undefined;
  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    reason = deleteSchema.parse(await parseJson(req)).reason;
  }

  const revoked = await revokeQr(employee.id, user.id, reason ?? null);
  if (revoked === 0) throw new HttpError(409, "This employee has no active QR code to revoke.");
  await audit(req, user, employee, "QR_REVOKED", `QR code revoked${reason ? `: ${reason}` : ""}`);
  return json({ ok: true, status: await getQrStatus(employee.id) });
});
