import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError } from "../../lib/http";
import { assertEmployeeIdInScope } from "../../lib/scope";
import { getBirthdayGreeting } from "../../lib/birthday";

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("employees.view");
  const url = req.nextUrl;
  const employeeId = url.searchParams.get("employeeId");

  if (!employeeId) {
    throw new HttpError(400, "Employee ID is required");
  }
  await assertEmployeeIdInScope(user, Number(employeeId));

  const wishes = await db.birthdayWish.findMany({
    where: { employeeId: Number(employeeId) },
    orderBy: { createdAt: "desc" },
    include: {
      sender: { select: { id: true, name: true } },
    },
  });

  return json({ wishes });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("employees.edit");
  const body = await parseJson(req);
  const { employeeId, message, isPredefined } = body;

  if (!employeeId) {
    throw new HttpError(400, "Employee ID is required");
  }
  await assertEmployeeIdInScope(user, Number(employeeId));

  // Verify employee exists
  const employee = await db.employee.findUnique({
    where: { id: Number(employeeId) },
    select: { id: true, fullName: true },
  });

  if (!employee) {
    throw new HttpError(404, "Employee not found");
  }

  // Use predefined greeting if no message provided
  const rawMessage = typeof message === "string" ? message.trim() : "";
  const finalMessage = rawMessage || getBirthdayGreeting(employee.fullName, true);

  // Basic content validation - prevent inappropriate content
  const inappropriateWords = ["abuse", "offensive", "inappropriate"]; // Extend as needed
  const lowerMessage = finalMessage.toLowerCase();
  for (const word of inappropriateWords) {
    if (lowerMessage.includes(word)) {
      throw new HttpError(400, "Message contains inappropriate content");
    }
  }

  const wish = await db.birthdayWish.create({
    data: {
      employeeId: Number(employeeId),
      senderId: user.id,
      senderName: user.name,
      message: finalMessage,
      isPredefined: typeof isPredefined === "boolean" ? isPredefined : !rawMessage,
    },
    include: {
      sender: { select: { id: true, name: true } },
    },
  });

  return json({ wish }, { status: 201 });
});