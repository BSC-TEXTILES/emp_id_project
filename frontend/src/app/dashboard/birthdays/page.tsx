import { requirePageUser } from "@bsc/backend/lib/auth";
import { sectionAccess } from "@bsc/backend/lib/sections";
import { db } from "@bsc/backend/lib/db";
import { employeeWhereFor, narrow } from "@bsc/backend/lib/scope";
import { BirthdayList } from "@/components/dashboard/birthday-list";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { DbTypes } from "@bsc/backend/database/types";

export const dynamic = "force-dynamic";

export default async function BirthdaysPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser("birthdays.view");
  const params = await searchParams;
  const TABS = ["today", "tomorrow", "week", "month"] as const;
  const requestedTab = typeof params.tab === "string" ? params.tab : "";
  const tab = (TABS as readonly string[]).includes(requestedTab) ? requestedTab : "today";

  const where: DbTypes.EmployeeWhereInput = {
    ...employeeWhereFor(user),
    statusCode: "ACTIVE",
    dateOfBirth: { not: null },
  };
  narrow(where, employeeWhereFor(user));
  // Birthdays reveal date of birth (Personal Information section).
  if (!sectionAccess(user).view.has("personal")) narrow(where, { id: -1 });

  const employees = await db.employee.findMany({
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

  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const birthdayEmployees = employees
    .filter((emp) => {
      if (!emp.dateOfBirth) return false;
      const dob = new Date(emp.dateOfBirth);
      const dobMonth = dob.getMonth();
      const dobDay = dob.getDate();

      let nextBday = new Date(now.getFullYear(), dobMonth, dobDay);
      if (nextBday < todayMidnight) {
        nextBday = new Date(now.getFullYear() + 1, dobMonth, dobDay);
      }

      const diffMs = nextBday.getTime() - todayMidnight.getTime();
      const daysUntil = Math.round(diffMs / (1000 * 60 * 60 * 24));
      return daysUntil >= 0 && daysUntil <= 30;
    })
    .map((emp) => {
      if (!emp.dateOfBirth) return null;
      const dob = new Date(emp.dateOfBirth);
      const dobMonth = dob.getMonth();
      const dobDay = dob.getDate();

      let nextBday = new Date(now.getFullYear(), dobMonth, dobDay);
      if (nextBday < todayMidnight) {
        nextBday = new Date(now.getFullYear() + 1, dobMonth, dobDay);
      }

      const diffMs = nextBday.getTime() - todayMidnight.getTime();
      const daysUntil = Math.round(diffMs / (1000 * 60 * 60 * 24));

      return {
        ...emp,
        dateOfBirth: emp.dateOfBirth.toISOString(),
        joiningDate: emp.joiningDate ? new Date(emp.joiningDate).toISOString() : null,
        locationName: emp.location?.name ?? null,
        locationCode: emp.location?.code ?? null,
        departmentName: emp.department?.name ?? null,
        sectionName: emp.section?.name ?? null,
        designationName: emp.designation?.name ?? null,
        age: calculateAge(emp.dateOfBirth),
        daysUntilBirthday: daysUntil,
      };
    })
    .filter(Boolean) as Array<{
      id: number;
      employeeCode: string;
      fullName: string;
      dateOfBirth: string;
      photoPath: string | null;
      locationId: number | null;
      locationName: string | null;
      locationCode: string | null;
      departmentName: string | null;
      sectionName: string | null;
      designationName: string | null;
      joiningDate: string | null;
      age: number;
      daysUntilBirthday: number;
    }>;

  birthdayEmployees.sort((a, b) => a.daysUntilBirthday - b.daysUntilBirthday);

  const todayBirthdays = birthdayEmployees.filter((e) => e.daysUntilBirthday === 0);
  const tomorrowBirthdays = birthdayEmployees.filter((e) => e.daysUntilBirthday === 1);
  const thisWeekBirthdays = birthdayEmployees.filter((e) => e.daysUntilBirthday > 1 && e.daysUntilBirthday <= 7);
  const thisMonthBirthdays = birthdayEmployees.filter((e) => e.daysUntilBirthday > 7 && e.daysUntilBirthday <= 30);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Employee Birthdays</h1>
        <p className="page-subtitle">View and celebrate employee birthdays across the organization.</p>
      </div>

      <Tabs defaultValue={tab}>
        <TabsList className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50/80 p-1 w-fit">
          <TabsTrigger value="today">🎂 Today ({todayBirthdays.length})</TabsTrigger>
          <TabsTrigger value="tomorrow">Tomorrow ({tomorrowBirthdays.length})</TabsTrigger>
          <TabsTrigger value="week">This Week ({thisWeekBirthdays.length})</TabsTrigger>
          <TabsTrigger value="month">This Month ({thisMonthBirthdays.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="today" className="mt-4">
          <BirthdayList
            title="Today's Birthdays"
            employees={todayBirthdays}
            emptyMessage="No birthdays today"
            showDaysUntil={false}
          />
        </TabsContent>

        <TabsContent value="tomorrow" className="mt-4">
          <BirthdayList
            title="Tomorrow's Birthdays"
            employees={tomorrowBirthdays}
            emptyMessage="No birthdays tomorrow"
          />
        </TabsContent>

        <TabsContent value="week" className="mt-4">
          <BirthdayList
            title="This Week's Birthdays"
            employees={thisWeekBirthdays}
            emptyMessage="No birthdays this week"
          />
        </TabsContent>

        <TabsContent value="month" className="mt-4">
          <BirthdayList
            title="This Month's Birthdays"
            employees={thisMonthBirthdays}
            emptyMessage="No birthdays this month"
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function calculateAge(dateOfBirth: string | Date): number {
  const dob = new Date(dateOfBirth);
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const monthDiff = today.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
    age--;
  }
  return age;
}