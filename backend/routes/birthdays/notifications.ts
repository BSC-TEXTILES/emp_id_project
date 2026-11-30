import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { requireApiUser, handler, json, HttpError } from "../../lib/http";
import { employeeWhereFor } from "../../lib/scope";
import {
  getTodaysBirthdays,
  getUpcomingBirthdays,
  getBirthdayNotificationRecipients,
  hasBirthdayNotificationBeenSent,
  createBirthdayNotification,
  getBirthdayGreeting,
} from "../../lib/birthday";
import { notifyRoles } from "../../lib/audit";
import { broadcast } from "../../lib/realtime";

/**
 * Check and send birthday notifications for today
 * This can be called by a cron job or manually
 */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("employees.edit");
  const url = req.nextUrl;
  const force = url.searchParams.get("force") === "1"; // Force send even if already sent

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Get all active employees with birthdays today (no location scoping for super admin)
  const allUsers = await prisma.user.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, locationId: true, role: { select: { code: true } } },
  });

  let totalSent = 0;
  let totalSkipped = 0;
  const errors: string[] = [];

  // Process for each user context (to respect location scoping)
  for (const rawUser of allUsers) {
    try {
      const u = {
        id: rawUser.id,
        locationId: rawUser.locationId,
        roleCode: rawUser.role.code,
        locationScoped: rawUser.role.code === "LOCATION_MANAGER",
      };
      const birthdays = await getTodaysBirthdays(u);

      for (const employee of birthdays) {
        // Check if notification already sent
        const alreadySent = await hasBirthdayNotificationBeenSent(employee.id, today, "BIRTHDAY_TODAY");
        if (alreadySent && !force) {
          totalSkipped++;
          continue;
        }

        // Get notification recipients
        const recipients = await getBirthdayNotificationRecipients(
          { locationId: employee.locationId, departmentId: null, floorId: null },
          u.id
        );

        if (recipients.length === 0) continue;

        // Create notification record
        await createBirthdayNotification(
          employee.id,
          employee.employeeCode,
          employee.fullName,
          employee.locationId,
          employee.locationName,
          employee.departmentName,
          today,
          recipients,
          "BIRTHDAY_TODAY"
        );

        // Send in-app notifications
        const greeting = getBirthdayGreeting(employee.fullName);
        await notifyRoles(
          [], // We'll use recipient IDs directly
          {
            type: "BIRTHDAY",
            title: `🎂 Birthday: ${employee.fullName}`,
            message: `${greeting} (${employee.employeeCode}) — ${employee.locationName ?? "N/A"} · ${employee.departmentName ?? "N/A"}`,
            link: `/dashboard/employees/${employee.id}`,
          },
          u.id
        );

        // Also create individual notifications for each recipient
        await prisma.notification.createMany({
          data: recipients.map((recipientId) => ({
            userId: recipientId,
            type: "BIRTHDAY",
            title: `🎂 Birthday: ${employee.fullName}`,
            message: `${greeting} (${employee.employeeCode}) — ${employee.locationName ?? "N/A"} · ${employee.departmentName ?? "N/A"}`,
            link: `/dashboard/employees/${employee.id}`,
          })),
          skipDuplicates: true,
        });

        totalSent++;
      }
    } catch (error) {
      errors.push(`User ${rawUser.id}: ${error instanceof Error ? error.message : "Unknown error"}`);
    }
  }

  // Broadcast update for real-time UI
  broadcast("BIRTHDAY_NOTIFICATIONS_SENT", { sent: totalSent, date: today.toISOString() });
  broadcast("METRICS_UPDATED", {});

  return json({
    sent: totalSent,
    skipped: totalSkipped,
    errors: errors.length > 0 ? errors : undefined,
  });
});

/**
 * Get birthday notification history
 */
export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("notifications.view");
  const url = req.nextUrl;
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
  const pageSize = Math.min(50, Math.max(10, Number(url.searchParams.get("pageSize") ?? 20)));
  const type = url.searchParams.get("type");

  const where: any = {};
  if (type) where.type = type;

  // Location scoping
  if (user.restricted) where.employee = { is: employeeWhereFor(user) };

  const [notifications, total] = await Promise.all([
    prisma.birthdayNotification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        employee: { select: { id: true, employeeCode: true, fullName: true, photoPath: true } },
      },
    }),
    prisma.birthdayNotification.count({ where }),
  ]);

  return json({ notifications, total, page, pageSize });
});