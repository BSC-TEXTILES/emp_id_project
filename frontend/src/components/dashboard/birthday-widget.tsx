"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Gift, CalendarDays, Users, ChevronRight } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDate, initials } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface BirthdayEmployee {
  id: number;
  employeeCode: string;
  fullName: string;
  dateOfBirth: string | null;
  photoPath: string | null;
  locationId: number | null;
  locationName: string | null;
  locationCode: string | null;
  departmentName: string | null;
  sectionName: string | null;
  designationName: string | null;
  joiningDate: string | null;
  age?: number;
  daysUntilBirthday?: number;
}

interface BirthdayStats {
  todayCount: number;
  tomorrowCount: number;
  upcoming7Count: number;
  upcoming30Count: number;
  todayBirthdays: BirthdayEmployee[];
  upcomingBirthdays: BirthdayEmployee[];
}

interface BirthdayWidgetProps {
  employees?: BirthdayEmployee[];
  locations?: { id: number; name: string; code: string }[];
}

export function BirthdayWidget({ employees: propEmployees, locations }: BirthdayWidgetProps) {
  const [stats, setStats] = useState<BirthdayStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"today" | "upcoming">("today");

  async function fetchBirthdays() {
    try {
      const res = await fetch("/api/birthdays?type=stats", {
        headers: { "x-requested-with": "bsc-hrms" },
      });
      if (!res.ok) throw new Error("Failed to fetch birthdays");
      const data = await res.json();
      setStats(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load birthdays");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // If props are provided, use them to compute stats
    if (propEmployees && propEmployees.length > 0) {
      const now = new Date();
      const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      
      const todayBirthdays = propEmployees.filter((emp) => emp.daysUntilBirthday === 0);
      const tomorrowBirthdays = propEmployees.filter((emp) => emp.daysUntilBirthday === 1);
      const upcoming7Birthdays = propEmployees.filter((emp) => emp.daysUntilBirthday !== undefined && emp.daysUntilBirthday > 0 && emp.daysUntilBirthday <= 7);
      const upcoming30Birthdays = propEmployees.filter((emp) => emp.daysUntilBirthday !== undefined && emp.daysUntilBirthday > 0 && emp.daysUntilBirthday <= 30);
      
      setStats({
        todayCount: todayBirthdays.length,
        tomorrowCount: tomorrowBirthdays.length,
        upcoming7Count: upcoming7Birthdays.length,
        upcoming30Count: upcoming30Birthdays.length,
        todayBirthdays,
        upcomingBirthdays: [...upcoming7Birthdays, ...propEmployees.filter((emp) => emp.daysUntilBirthday !== undefined && emp.daysUntilBirthday > 7 && emp.daysUntilBirthday <= 30)].sort((a, b) => (a.daysUntilBirthday ?? 999) - (b.daysUntilBirthday ?? 999)),
      });
      setLoading(false);
    } else {
      fetchBirthdays();
      // Refresh every 5 minutes
      const interval = setInterval(fetchBirthdays, 5 * 60 * 1000);
      return () => clearInterval(interval);
    }
  }, [propEmployees]);

  if (loading) {
    return (
      <Card className="h-full">
        <CardHeader title="Today's Birthdays" description="Loading..." />
        <div className="p-5 space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3 animate-pulse">
              <div className="h-10 w-10 rounded-full bg-slate-200" />
              <div className="flex-1 space-y-1">
                <div className="h-4 w-32 bg-slate-200 rounded" />
                <div className="h-3 w-24 bg-slate-200 rounded" />
              </div>
            </div>
          ))}
        </div>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="h-full">
        <CardHeader title="Today's Birthdays" />
        <div className="p-5 text-center text-red-600">{error}</div>
      </Card>
    );
  }

  const todayBirthdays = stats?.todayBirthdays ?? [];
  const upcomingBirthdays = stats?.upcomingBirthdays ?? [];

  return (
    <Card className="h-full flex flex-col">
      <CardHeader
        title={
          <div className="flex items-center gap-2">
            <Gift className="h-5 w-5 text-rose-600" />
            <span>Birthdays</span>
          </div>
        }
        description={
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Badge tone={todayBirthdays.length > 0 ? "green" : "slate"} className="gap-1">
              <CalendarDays className="h-3 w-3" /> Today: {stats?.todayCount ?? 0}
            </Badge>
            <Badge tone="blue" className="gap-1">
              <CalendarDays className="h-3 w-3" /> Tomorrow: {stats?.tomorrowCount ?? 0}
            </Badge>
            <Badge tone="amber" className="gap-1">
              <CalendarDays className="h-3 w-3" /> This Week: {stats?.upcoming7Count ?? 0}
            </Badge>
          </div>
        }
      />

      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {/* Tab navigation */}
        <div className="flex border-b border-slate-200">
          <button
            onClick={() => setActiveTab("today")}
            className={cn(
              "px-3 py-2 text-sm font-medium border-b-2 transition-colors",
              activeTab === "today"
                ? "border-rose-500 text-rose-600"
                : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            Today ({todayBirthdays.length})
          </button>
          <button
            onClick={() => setActiveTab("upcoming")}
            className={cn(
              "px-3 py-2 text-sm font-medium border-b-2 transition-colors",
              activeTab === "upcoming"
                ? "border-blue-500 text-blue-600"
                : "border-transparent text-slate-500 hover:text-slate-700"
            )}
          >
            Upcoming ({upcomingBirthdays.length})
          </button>
        </div>

        {/* Today's Birthdays */}
        {activeTab === "today" ? (
          todayBirthdays.length > 0 ? (
            <div className="space-y-3">
              {todayBirthdays.map((emp) => (
                <Link
                  key={emp.id}
                  href={`/dashboard/employees/${emp.id}`}
                  className="flex items-center gap-3 p-3 rounded-lg border border-rose-100 bg-rose-50 hover:bg-rose-100 transition-colors group"
                >
                  <div className="relative h-12 w-10 flex-shrink-0">
                    {emp.photoPath ? (
                      <img
                        src={`/api/employees/${emp.id}/photo`}
                        alt={emp.fullName}
                        className="h-full w-full rounded-lg object-cover border border-rose-200"
                      />
                    ) : (
                      <div className="h-full w-full rounded-lg bg-rose-100 flex items-center justify-center text-rose-700 font-bold text-sm">
                        {initials(emp.fullName)}
                      </div>
                    )}
                    <span className="absolute -bottom-1 -right-1 h-5 w-5 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                      <Gift className="h-3 w-3" />
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900 group-hover:text-rose-700">{emp.fullName}</p>
                    <p className="text-xs text-slate-500 font-mono">{emp.employeeCode}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {emp.locationName ?? "N/A"} · {emp.departmentName ?? "N/A"}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </Link>
              ))}
            </div>
          ) : (
            <div className="text-center py-8 text-slate-500">
              <Gift className="mx-auto h-12 w-12 text-slate-300" />
              <p className="mt-2">No birthdays today</p>
            </div>
          )
        ) : (
          // Upcoming Birthdays
          upcomingBirthdays.length > 0 ? (
            <div className="space-y-3">
              {upcomingBirthdays.slice(0, 10).map((emp) => (
                <Link
                  key={emp.id}
                  href={`/dashboard/employees/${emp.id}`}
                  className="flex items-center gap-3 p-3 rounded-lg border border-slate-100 hover:bg-slate-50 transition-colors"
                >
                  <div className="h-10 w-10 flex-shrink-0 rounded-lg bg-slate-100 flex items-center justify-center overflow-hidden">
                    {emp.photoPath ? (
                      <img
                        src={`/api/employees/${emp.id}/photo`}
                        alt={emp.fullName}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="text-slate-500 font-medium text-sm">{initials(emp.fullName)}</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900">{emp.fullName}</p>
                    <p className="text-xs text-slate-500 font-mono">{emp.employeeCode}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {emp.locationName ?? "N/A"} · {emp.departmentName ?? "N/A"}
                    </p>
                  </div>
                  <div className="text-right">
                    {emp.daysUntilBirthday !== undefined && emp.daysUntilBirthday >= 0 && (
                      <Badge
                        tone={emp.daysUntilBirthday === 0 ? "green" : emp.daysUntilBirthday <= 2 ? "amber" : "blue"}
                        className="text-xs"
                      >
                        {emp.daysUntilBirthday === 0 ? "Today" : emp.daysUntilBirthday === 1 ? "Tomorrow" : `In ${emp.daysUntilBirthday} days`}
                      </Badge>
                    )}
                  </div>
                </Link>
              ))}
              {upcomingBirthdays.length > 10 && (
                <Link
                  href="/dashboard/birthdays"
                  className="text-center text-sm font-medium text-brand-700 hover:underline"
                >
                  View all {upcomingBirthdays.length} upcoming birthdays →
                </Link>
              )}
            </div>
          ) : (
            <div className="text-center py-8 text-slate-500">
              <CalendarDays className="mx-auto h-12 w-12 text-slate-300" />
              <p className="mt-2">No upcoming birthdays</p>
            </div>
          )
        )}

        {/* Quick Actions */}
        <div className="pt-3 border-t border-slate-100 flex gap-2">
          <Link href="/dashboard/birthdays" className="flex-1">
            <Button variant="outline" size="sm" className="w-full justify-center">
              <CalendarDays className="h-3.5 w-3.5 mr-1.5" />
              View All
            </Button>
          </Link>
          <Link href="/dashboard/notifications?type=BIRTHDAY" className="flex-1">
            <Button variant="outline" size="sm" className="w-full justify-center">
              <Users className="h-3.5 w-3.5 mr-1.5" />
              Notifications
            </Button>
          </Link>
        </div>
      </div>
    </Card>
  );
}