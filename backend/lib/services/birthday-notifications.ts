import { prisma, ensureDbSynced } from "../db";
import { HR_ROLES } from "../audit";

export async function dispatchDailyBirthdayNotifications(): Promise<{
  processed: number;
  notifiedEmployees: string[];
}> {
  await ensureDbSynced().catch(() => undefined);

  const now = new Date();
  const currentMonth = now.getMonth();
  const currentDay = now.getDate();
  const todayDateStr = `${now.getFullYear()}-${String(currentMonth + 1).padStart(2, "0")}-${String(currentDay).padStart(2, "0")}`;
  const todayDate = new Date(`${todayDateStr}T00:00:00.000Z`);

  // Find all active employees with date of birth set
  const employees = await prisma.employee.findMany({
    where: {
      statusCode: "ACTIVE",
      dateOfBirth: { not: null },
    },
    select: {
      id: true,
      employeeCode: true,
      fullName: true,
      dateOfBirth: true,
      locationId: true,
      location: { select: { id: true, code: true, name: true } },
      department: { select: { name: true } },
      designation: { select: { name: true } },
    },
  });

  const todayBirthdays = employees.filter((emp) => {
    if (!emp.dateOfBirth) return false;
    const dob = new Date(emp.dateOfBirth);
    return dob.getMonth() === currentMonth && dob.getDate() === currentDay;
  });

  const notifiedEmployees: string[] = [];

  for (const emp of todayBirthdays) {
    try {
      // Check if already notified for today
      const existing = await prisma.birthdayNotification.findFirst({
        where: {
          employeeId: emp.id,
          notificationDate: todayDate,
          type: "BIRTHDAY_TODAY",
        },
      });

      if (existing) continue;

      // Find recipient users: Super Admins, HR Admins, HR Executives, and Floor/Location Managers
      const recipients = await prisma.user.findMany({
        where: {
          status: "ACTIVE",
          OR: [
            { role: { code: { in: HR_ROLES } } },
            {
              role: { code: "LOCATION_MANAGER" },
              locationId: emp.locationId ?? undefined,
            },
          ],
        },
        select: { id: true },
      });

      if (recipients.length > 0) {
        // Create in-app notifications
        const title = `🎂 Today is ${emp.fullName}'s Birthday!`;
        const message = `${emp.fullName} (${emp.employeeCode} · ${emp.designation?.name ?? "Staff"} at ${emp.location?.name ?? "BSC Textiles"}) is celebrating their birthday today!`;
        const link = `/dashboard/employees/${emp.id}`;

        await prisma.notification.createMany({
          data: recipients.map((r) => ({
            userId: r.id,
            type: "BIRTHDAY_ALERT",
            title,
            message,
            link,
          })),
        });

        // Record in birthday_notifications table for deduplication
        await prisma.birthdayNotification.create({
          data: {
            employeeId: emp.id,
            employeeCode: emp.employeeCode,
            employeeName: emp.fullName,
            locationId: emp.locationId,
            locationName: emp.location?.name ?? null,
            departmentName: emp.department?.name ?? null,
            notificationDate: todayDate,
            notifiedUserIds: recipients.map((r) => r.id),
            type: "BIRTHDAY_TODAY",
            sentAt: new Date(),
          },
        });

        notifiedEmployees.push(`${emp.fullName} (${emp.employeeCode})`);
      }
    } catch (err) {
      console.error(`[birthday-notifications] Error processing ${emp.employeeCode}:`, err);
    }
  }

  return {
    processed: todayBirthdays.length,
    notifiedEmployees,
  };
}
