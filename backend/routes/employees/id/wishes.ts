import { NextRequest, NextResponse } from "next/server";
import { prisma, ensureDbSynced } from "../../../lib/db";
import { requireApiUser, handler, parseJson, HttpError } from "../../../lib/http";
import {assertEmployeeIdInScope} from "../../../lib/scope";
import { logActivity } from "../../../lib/audit";

export const GET = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("employees.view");
  const { id } = await ctx.params;
  const employeeId = Number(id);
  if (!employeeId || isNaN(employeeId)) throw new HttpError(400, "Invalid employee ID");

  await ensureDbSynced().catch(() => undefined);

  const wishes = await prisma.birthdayWish.findMany({
    where: { employeeId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return NextResponse.json({ wishes });
});

export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("employees.view");
  const { id } = await ctx.params;
  const employeeId = Number(id);
  if (!employeeId || isNaN(employeeId)) throw new HttpError(400, "Invalid employee ID");

  const body = await parseJson(req);
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const isPredefined = Boolean(body.isPredefined);

  if (!message || message.length < 3) {
    throw new HttpError(400, "Birthday greeting message must be at least 3 characters long");
  }

  await ensureDbSynced().catch(() => undefined);

  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { id: true, employeeCode: true, fullName: true, locationId: true },
  });

  if (!employee) throw new HttpError(404, "Employee not found");
  await assertEmployeeIdInScope(user, employee.id);

  const wish = await prisma.birthdayWish.create({
    data: {
      employeeId: employee.id,
      senderId: user.id,
      senderName: user.name,
      message,
      isPredefined,
    },
  });

  // Log in employee activity
  await logActivity({
    employeeId: employee.id,
    action: "BIRTHDAY_WISH_SENT",
    details: `Birthday wish sent by ${user.name}: "${message.slice(0, 80)}${message.length > 80 ? "..." : ""}"`,
    actorId: user.id,
  });

  return NextResponse.json({
    success: true,
    message: `Birthday greeting sent to ${employee.fullName}!`,
    wish,
  });
});
