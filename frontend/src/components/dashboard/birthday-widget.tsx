"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Gift, CalendarDays, ChevronRight } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { initials } from "@/lib/format";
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

export function BirthdayWidget({ employees: propEmployees }: BirthdayWidgetProps) {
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
        <CardHeader title="Birthdays" description="Loading the next 30 days" />
        <div className="grid gap-3 p-5 md:grid-cols-2" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="skeleton h-9 w-9 rounded-full" />
              <div className="flex-1 space-y-1.5">
                <div className="skeleton h-3.5 w-36" />
                <div className="skeleton h-3 w-24" />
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
        <CardHeader title="Birthdays" />
        <div role="alert" className="flex flex-col items-center gap-3 px-5 py-8 text-center text-sm text-slate-600">
          <p>{error}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setError(null);
              setLoading(true);
              void fetchBirthdays();
            }}
          >
            Try again
          </Button>
        </div>
      </Card>
    );
  }

  const todayBirthdays = stats?.todayBirthdays ?? [];
  const upcomingBirthdays = stats?.upcomingBirthdays ?? [];
  const list = activeTab === "today" ? todayBirthdays : upcomingBirthdays.slice(0, 10);

  const tabs = [
    { key: "today" as const, label: "Today", count: todayBirthdays.length },
    { key: "upcoming" as const, label: "Next 30 days", count: upcomingBirthdays.length },
  ];

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Gift className="h-4 w-4 text-slate-500" aria-hidden />
            Birthdays
          </span>
        }
        description={`${stats?.todayCount ?? 0} today · ${stats?.tomorrowCount ?? 0} tomorrow · ${stats?.upcoming7Count ?? 0} this week`}
        action={
          <div className="flex items-center gap-3 text-xs font-medium">
            <Link href="/dashboard/notifications?type=BIRTHDAY" className="text-slate-600 hover:text-slate-900 hover:underline">
              Notifications
            </Link>
            <Link href="/dashboard/birthdays" className="text-brand-700 hover:underline">
              View all
            </Link>
          </div>
        }
      />

      <div className="flex-1 px-5 pb-5">
        <div role="tablist" aria-label="Birthday range" className="flex gap-5 border-b border-slate-200">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                "-mb-px inline-flex items-center gap-1.5 border-b-2 py-2.5 text-sm font-medium transition-colors duration-fast",
                activeTab === tab.key
                  ? "border-brand-600 text-slate-900"
                  : "border-transparent text-slate-500 hover:text-slate-800",
              )}
            >
              {tab.label}
              <span className={cn("rounded-full px-1.5 text-2xs font-semibold tabular-nums", activeTab === tab.key ? "bg-brand-50 text-brand-700" : "bg-slate-100 text-slate-500")}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {list.length > 0 ? (
          <ul role="tabpanel" className="mt-3 grid gap-x-6 md:grid-cols-2">
            {list.map((emp) => {
              const days = emp.daysUntilBirthday;
              return (
                <li key={emp.id}>
                  <Link
                    href={`/dashboard/employees/${emp.id}`}
                    className="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors duration-fast hover:bg-slate-50"
                  >
                    <span className="relative h-9 w-9 shrink-0">
                      {emp.photoPath ? (
                        <img
                          src={`/api/employees/${emp.id}/photo`}
                          alt=""
                          loading="lazy"
                          className="h-full w-full rounded-full border border-slate-200 object-cover"
                        />
                      ) : (
                        <span className="grid h-full w-full place-items-center rounded-full bg-slate-100 text-2xs font-semibold text-slate-600">
                          {initials(emp.fullName)}
                        </span>
                      )}
                      {days === 0 ? (
                        <span className="absolute -bottom-0.5 -right-0.5 grid h-4 w-4 place-items-center rounded-full bg-rose-600 text-white ring-2 ring-white">
                          <Gift className="h-2.5 w-2.5" aria-hidden />
                        </span>
                      ) : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-800 group-hover:text-slate-900">{emp.fullName}</span>
                      <span className="block truncate text-xs text-slate-500">
                        <span className="font-mono">{emp.employeeCode}</span> · {emp.locationName ?? "No location"} · {emp.departmentName ?? "No department"}
                      </span>
                    </span>
                    {days !== undefined && days >= 0 ? (
                      <Badge tone={days === 0 ? "green" : days <= 2 ? "amber" : "slate"} dot={false} className="shrink-0">
                        {days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`}
                      </Badge>
                    ) : null}
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 group-hover:text-slate-500" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <div role="tabpanel" className="flex items-center gap-3 py-6 text-sm text-slate-500">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-slate-400">
              <CalendarDays className="h-4 w-4" aria-hidden />
            </span>
            {activeTab === "today"
              ? upcomingBirthdays.length
                ? `No birthdays today. The next is ${upcomingBirthdays[0].fullName}, ${upcomingBirthdays[0].daysUntilBirthday === 1 ? "tomorrow" : `in ${upcomingBirthdays[0].daysUntilBirthday} days`}.`
                : "No birthdays today."
              : "No birthdays in the next 30 days."}
          </div>
        )}

        {activeTab === "upcoming" && upcomingBirthdays.length > 10 ? (
          <Link href="/dashboard/birthdays" className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">
            View all {upcomingBirthdays.length} upcoming birthdays <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        ) : null}
      </div>
    </Card>
  );
}
