import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError } from "../../lib/http";

export const GET = handler(async () => {
  const user = await requireApiUser("notifications.view");

  let settings = await prisma.notificationSetting.findUnique({
    where: { userId: user.id },
  });

  if (!settings) {
    // Create default settings
    settings = await prisma.notificationSetting.create({
      data: {
        userId: user.id,
        birthdayEnabled: true,
        upcomingEnabled: true,
        upcomingDays: 7,
        reminderTime: "09:00",
        notifyOwnLocationOnly: true,
        notifyFloorManagers: true,
      },
    });
  }

  return json({ settings });
});

export const PATCH = handler(async (req: NextRequest) => {
  const user = await requireApiUser("notifications.view");
  const body = await parseJson(req);

  const birthdayEnabled = typeof body.birthdayEnabled === "boolean" ? body.birthdayEnabled : undefined;
  const upcomingEnabled = typeof body.upcomingEnabled === "boolean" ? body.upcomingEnabled : undefined;
  const upcomingDays = typeof body.upcomingDays === "number" ? body.upcomingDays : undefined;
  const reminderTime = typeof body.reminderTime === "string" ? body.reminderTime : undefined;
  const notifyOwnLocationOnly = typeof body.notifyOwnLocationOnly === "boolean" ? body.notifyOwnLocationOnly : undefined;
  const notifyFloorManagers = typeof body.notifyFloorManagers === "boolean" ? body.notifyFloorManagers : undefined;

  // Validate upcomingDays
  if (upcomingDays !== undefined && (upcomingDays < 1 || upcomingDays > 90)) {
    throw new HttpError(400, "Upcoming days must be between 1 and 90");
  }

  // Validate reminderTime format (HH:mm)
  if (reminderTime !== undefined && !/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(reminderTime)) {
    throw new HttpError(400, "Reminder time must be in HH:mm format");
  }

  const settings = await prisma.notificationSetting.upsert({
    where: { userId: user.id },
    update: {
      ...(birthdayEnabled !== undefined && { birthdayEnabled }),
      ...(upcomingEnabled !== undefined && { upcomingEnabled }),
      ...(upcomingDays !== undefined && { upcomingDays }),
      ...(reminderTime !== undefined && { reminderTime }),
      ...(notifyOwnLocationOnly !== undefined && { notifyOwnLocationOnly }),
      ...(notifyFloorManagers !== undefined && { notifyFloorManagers }),
    },
    create: {
      userId: user.id,
      birthdayEnabled: birthdayEnabled ?? true,
      upcomingEnabled: upcomingEnabled ?? true,
      upcomingDays: upcomingDays ?? 7,
      reminderTime: reminderTime ?? "09:00",
      notifyOwnLocationOnly: notifyOwnLocationOnly ?? true,
      notifyFloorManagers: notifyFloorManagers ?? true,
    },
  });

  return json({ settings });
});