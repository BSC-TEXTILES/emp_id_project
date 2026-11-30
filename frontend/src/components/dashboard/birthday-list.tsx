"use client";

import Link from "next/link";
import { Gift, CalendarDays, Users, MapPin, Building2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDate, initials } from "@/lib/format";
import { cn } from "@/lib/utils";

interface BirthdayEmployee {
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
}

interface BirthdayListProps {
  title: string;
  employees: BirthdayEmployee[];
  emptyMessage: string;
  showDaysUntil?: boolean;
}

export function BirthdayList({ title, employees, emptyMessage, showDaysUntil = true }: BirthdayListProps) {
  return (
    <Card>
      <div className="px-5 py-4 border-b border-slate-100">
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      </div>
      {employees.length > 0 ? (
        <div className="divide-y divide-slate-100">
          {employees.map((emp) => (
            <Link
              key={emp.id}
              href={`/dashboard/employees/${emp.id}`}
              className="flex items-center gap-4 p-4 hover:bg-slate-50 transition-colors group"
            >
              <div className="relative h-14 w-12 flex-shrink-0">
                {emp.photoPath ? (
                  <img
                    src={`/api/employees/${emp.id}/photo`}
                    alt={emp.fullName}
                    className="h-full w-full rounded-lg object-cover border border-slate-200"
                  />
                ) : (
                  <div className="h-full w-full rounded-lg bg-slate-100 flex items-center justify-center text-slate-500 font-bold text-sm">
                    {initials(emp.fullName)}
                  </div>
                )}
                {showDaysUntil && emp.daysUntilBirthday !== undefined && emp.daysUntilBirthday >= 0 && (
                  <span
                    className={cn(
                      "absolute -bottom-1 -right-1 h-5 w-5 rounded-full text-white text-[10px] font-bold flex items-center justify-center",
                      emp.daysUntilBirthday === 0 ? "bg-rose-500" : emp.daysUntilBirthday === 1 ? "bg-amber-500" : "bg-blue-500"
                    )}
                  >
                    {emp.daysUntilBirthday === 0 ? (
                      <Gift className="h-3 w-3" />
                    ) : emp.daysUntilBirthday === 1 ? (
                      <CalendarDays className="h-3 w-3" />
                    ) : (
                      <span>{emp.daysUntilBirthday}</span>
                    )}
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-900 group-hover:text-brand-700">{emp.fullName}</p>
                <p className="text-xs text-slate-500 font-mono">{emp.employeeCode}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="flex items-center gap-1">
                    <CalendarDays className="h-3 w-3" />
                    {formatDate(emp.dateOfBirth)} (Age: {emp.age})
                  </span>
                  {emp.locationName && (
                    <span className="flex items-center gap-1">
                      <MapPin className="h-3 w-3" />
                      {emp.locationName}
                    </span>
                  )}
                  {emp.departmentName && (
                    <span className="flex items-center gap-1">
                      <Building2 className="h-3 w-3" />
                      {emp.departmentName}
                    </span>
                  )}
                </div>
              </div>
              {showDaysUntil && emp.daysUntilBirthday !== undefined && emp.daysUntilBirthday > 0 && (
                <Badge
                  tone={emp.daysUntilBirthday <= 2 ? "amber" : "blue"}
                  className="text-xs whitespace-nowrap"
                >
                  {emp.daysUntilBirthday === 1 ? "Tomorrow" : `In ${emp.daysUntilBirthday} days`}
                </Badge>
              )}
            </Link>
          ))}
        </div>
      ) : (
        <div className="px-5 py-12 text-center text-slate-500">
          <Gift className="mx-auto h-14 w-14 text-slate-300" />
          <p className="mt-3 text-lg">{emptyMessage}</p>
        </div>
      )}
    </Card>
  );
}