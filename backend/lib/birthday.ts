/**
 * Birthday Utilities
 * Handles birthday calculations, upcoming birthdays, and birthday-related operations
 */

import { prisma } from "./db";

export interface BirthdayEmployee {
  id: number;
  employeeCode: string;
  fullName: string;
  dateOfBirth: Date | null;
  photoPath: string | null;
  locationId: number | null;
  locationName: string | null;
  locationCode: string | null;
  departmentName: string | null;
  sectionName: string | null;
  designationName: string | null;
  joiningDate: Date | null;
  age?: number;
}

/**
 * Check if a date is today (ignoring year)
 */
export function isBirthdayToday(dateOfBirth: Date | string | null | undefined): boolean {
  if (!dateOfBirth) return false;
  const dob = typeof dateOfBirth === "string" ? new Date(dateOfBirth) : dateOfBirth;
  if (isNaN(dob.getTime())) return false;
  const today = new Date();
  return dob.getMonth() === today.getMonth() && dob.getDate() === today.getDate();
}

/**
 * Get the next birthday date for a given date of birth
 */
export function getNextBirthday(dateOfBirth: Date | string | null | undefined): Date | null {
  if (!dateOfBirth) return null;
  const dob = typeof dateOfBirth === "string" ? new Date(dateOfBirth) : dateOfBirth;
  if (isNaN(dob.getTime())) return null;
  
  const today = new Date();
  let nextBirthday = new Date(today.getFullYear(), dob.getMonth(), dob.getDate());
  
  // If birthday already passed this year, get next year's birthday
  if (nextBirthday < today) {
    nextBirthday = new Date(today.getFullYear() + 1, dob.getMonth(), dob.getDate());
  }
  
  return nextBirthday;
}

/**
 * Calculate days until next birthday
 */
export function getDaysUntilBirthday(dateOfBirth: Date | string | null | undefined): number | null {
  const nextBirthday = getNextBirthday(dateOfBirth);
  if (!nextBirthday) return null;
  
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  nextBirthday.setHours(0, 0, 0, 0);
  
  const diffTime = nextBirthday.getTime() - today.getTime();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

/**
 * Get employees with birthdays today
 */
/** Caller identity for birthday lists. scopeWhere (from employeeWhereFor) applies the full record scope. */
export type BirthdayScopeUser = { id: number; locationScoped: boolean; locationId: number | null; roleCode: string; scopeWhere?: object };

export async function getTodaysBirthdays(user: BirthdayScopeUser): Promise<BirthdayEmployee[]> {
  const today = new Date();
  const month = today.getMonth() + 1; // 1-based month
  const day = today.getDate();

  const where: any = {
    statusCode: "ACTIVE",
    dateOfBirth: {
      not: null,
    },
  };

  // Location scoping for non-super-admin users
  if (user.scopeWhere) where.AND = [user.scopeWhere];
  else if (user.locationScoped && user.locationId) {
    where.locationId = user.locationId;
  }

  const employees = await prisma.employee.findMany({
    where,
    select: {
      id: true,
      employeeCode: true,
      fullName: true,
      dateOfBirth: true,
      photoPath: true,
      locationId: true,
      departmentId: true,
      sectionId: true,
      designationId: true,
      joiningDate: true,
      location: { select: { id: true, name: true, code: true } },
      department: { select: { name: true } },
      section: { select: { name: true } },
      designation: { select: { name: true } },
    },
  });

  // Filter for today's birthdays and add age
  return employees
    .filter((emp) => {
      if (!emp.dateOfBirth) return false;
      const dob = new Date(emp.dateOfBirth);
      return dob.getMonth() + 1 === month && dob.getDate() === day;
    })
    .map((emp) => ({
      ...emp,
      locationName: emp.location?.name ?? null,
      locationCode: emp.location?.code ?? null,
      departmentName: emp.department?.name ?? null,
      sectionName: emp.section?.name ?? null,
      designationName: emp.designation?.name ?? null,
      age: calculateAge(emp.dateOfBirth!),
    }));
}

/**
 * Get upcoming birthdays within specified days
 */
export async function getUpcomingBirthdays(
  user: BirthdayScopeUser,
  days: number = 7
): Promise<BirthdayEmployee[]> {
  const today = new Date();
  const endDate = new Date(today);
  endDate.setDate(today.getDate() + days);

  const where: any = {
    statusCode: "ACTIVE",
    dateOfBirth: {
      not: null,
    },
  };

  if (user.scopeWhere) where.AND = [user.scopeWhere];
  else if (user.locationScoped && user.locationId) {
    where.locationId = user.locationId;
  }

  const employees = await prisma.employee.findMany({
    where,
    select: {
      id: true,
      employeeCode: true,
      fullName: true,
      dateOfBirth: true,
      photoPath: true,
      locationId: true,
      departmentId: true,
      sectionId: true,
      designationId: true,
      joiningDate: true,
      location: { select: { id: true, name: true, code: true } },
      department: { select: { name: true } },
      section: { select: { name: true } },
      designation: { select: { name: true } },
    },
  });

  // Filter for upcoming birthdays
  return employees
    .filter((emp) => {
      if (!emp.dateOfBirth) return false;
      const daysUntil = getDaysUntilBirthday(emp.dateOfBirth);
      return daysUntil !== null && daysUntil >= 0 && daysUntil <= days;
    })
    .map((emp) => ({
      ...emp,
      locationName: emp.location?.name ?? null,
      locationCode: emp.location?.code ?? null,
      departmentName: emp.department?.name ?? null,
      sectionName: emp.section?.name ?? null,
      designationName: emp.designation?.name ?? null,
      age: calculateAge(emp.dateOfBirth!),
      daysUntilBirthday: getDaysUntilBirthday(emp.dateOfBirth),
    }))
    .sort((a, b) => (a.daysUntilBirthday ?? 999) - (b.daysUntilBirthday ?? 999));
}

/**
 * Get birthday statistics for dashboard
 */
export async function getBirthdayStats(user: BirthdayScopeUser) {
  const [today, tomorrow, upcoming7, upcoming30] = await Promise.all([
    getTodaysBirthdays(user),
    getUpcomingBirthdays(user, 1),
    getUpcomingBirthdays(user, 7),
    getUpcomingBirthdays(user, 30),
  ]);

  return {
    todayCount: today.length,
    tomorrowCount: tomorrow.length,
    upcoming7Count: upcoming7.length,
    upcoming30Count: upcoming30.length,
    todayBirthdays: today,
    upcomingBirthdays: upcoming7,
  };
}

/**
 * Calculate age from date of birth
 */
export function calculateAge(dateOfBirth: Date | string): number {
  const dob = typeof dateOfBirth === "string" ? new Date(dateOfBirth) : dateOfBirth;
  if (isNaN(dob.getTime())) return 0;
  
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const monthDiff = today.getMonth() - dob.getMonth();
  
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
    age--;
  }
  
  return age;
}

/**
 * Get birthday greeting message
 */
export function getBirthdayGreeting(employeeName: string, isPredefined: boolean = true): string {
  const predefinedGreetings = [
    `Happy Birthday, ${employeeName}! Wishing you a wonderful day filled with joy and happiness!`,
    `Many happy returns of the day, ${employeeName}! May this year bring you success and prosperity!`,
    `Happy Birthday, ${employeeName}! Hope your special day is as amazing as you are!`,
    `Wishing you a fantastic birthday, ${employeeName}! Enjoy your day to the fullest!`,
    `Happy Birthday, ${employeeName}! Here's to another year of great achievements!`,
  ];

  if (isPredefined) {
    // Use a consistent greeting based on employee name for reproducibility
    const index = employeeName.length % predefinedGreetings.length;
    return predefinedGreetings[index];
  }

  return `Happy Birthday, ${employeeName}!`;
}

/**
 * Check if birthday notification already sent for today
 */
export async function hasBirthdayNotificationBeenSent(
  employeeId: number,
  notificationDate: Date,
  type: string = "BIRTHDAY_TODAY"
): Promise<boolean> {
  const existing = await prisma.birthdayNotification.findUnique({
    where: {
      employeeId_notificationDate_type: {
        employeeId,
        notificationDate,
        type,
      },
    },
    select: { id: true },
  });

  return !!existing;
}

/**
 * Create birthday notification record
 */
export async function createBirthdayNotification(
  employeeId: number,
  employeeCode: string,
  employeeName: string,
  locationId: number | null,
  locationName: string | null,
  departmentName: string | null,
  notificationDate: Date,
  notifiedUserIds: number[],
  type: string = "BIRTHDAY_TODAY"
): Promise<void> {
  await prisma.birthdayNotification.create({
    data: {
      employeeId,
      employeeCode,
      employeeName,
      locationId,
      locationName,
      departmentName,
      notificationDate,
      notifiedUserIds,
      type,
      sentAt: new Date(),
    },
  });
}

/**
 * Get users who should receive birthday notifications for an employee
 */
export async function getBirthdayNotificationRecipients(
  employee: { locationId: number | null; departmentId: number | null; floorId: number | null },
  currentUserId: number
): Promise<number[]> {
  const recipients = new Set<number>();

  // Get HR and Admin users
  const hrAdmins = await prisma.user.findMany({
    where: {
      status: "ACTIVE",
      role: { code: { in: ["SUPER_ADMIN", "HR_ADMIN", "HR_EXECUTIVE"] } },
      ...(currentUserId ? { id: { not: currentUserId } } : {}),
    },
    select: { id: true },
  });

  hrAdmins.forEach((u) => recipients.add(u.id));

  // Get floor managers for the employee's location/floor
  const floorManagers = await prisma.user.findMany({
    where: {
      status: "ACTIVE",
      role: { code: { in: ["FLOOR_MANAGER", "STORE_MANAGER"] } },
      ...(currentUserId ? { id: { not: currentUserId } } : {}),
      ...(employee.locationId ? { locationId: employee.locationId } : {}),
    },
    select: { id: true },
  });

  floorManagers.forEach((u) => recipients.add(u.id));

  return Array.from(recipients);
}