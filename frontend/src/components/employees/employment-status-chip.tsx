"use client";

import { AlertOctagon, CheckCircle2, Clock, PauseCircle, ShieldAlert, XCircle } from "lucide-react";
import { cn } from "@bsc/backend/lib/utils";

type StyleSpec = {
  label: string;
  solidClass: string;
  subtleClass: string;
  icon: React.ElementType;
};

export function employmentStatusVisual(statusCode: string | null | undefined, workingStatus?: string | null): StyleSpec {
  const code = (statusCode ?? "INACTIVE").toUpperCase();
  const ws = (workingStatus ?? "").toUpperCase();

  if (code === "ACTIVE") {
    return {
      label: ws === "WORKING" ? "ACTIVE / WORKING" : "ACTIVE",
      solidClass: "bg-emerald-600 text-white border-emerald-700",
      subtleClass: "bg-emerald-50 text-emerald-800 border-emerald-300",
      icon: CheckCircle2,
    };
  }
  if (code === "ON_LEAVE") {
    return {
      label: "ON LEAVE",
      solidClass: "bg-yellow-400 text-yellow-950 border-yellow-500",
      subtleClass: "bg-yellow-100 text-yellow-900 border-yellow-400",
      icon: PauseCircle,
    };
  }
  if (code === "SUSPENDED") {
    return {
      label: "SUSPENDED",
      solidClass: "bg-red-600 text-white border-red-700",
      subtleClass: "bg-red-100 text-red-900 border-red-400",
      icon: AlertOctagon,
    };
  }
  if (code === "TERMINATED") {
    return {
      label: "TERMINATED",
      solidClass: "bg-red-600 text-white border-red-700",
      subtleClass: "bg-red-100 text-red-900 border-red-400",
      icon: XCircle,
    };
  }
  if (code === "RESIGNED") {
    return {
      label: "RESIGNED",
      solidClass: "bg-slate-600 text-white border-slate-700",
      subtleClass: "bg-slate-200 text-slate-800 border-slate-400",
      icon: XCircle,
    };
  }
  if (code === "INACTIVE") {
    return {
      label: "INACTIVE",
      solidClass: "bg-slate-600 text-white border-slate-700",
      subtleClass: "bg-slate-200 text-slate-800 border-slate-400",
      icon: XCircle,
    };
  }
  if (code === "PENDING" || code === "PENDING_VERIFICATION") {
    return {
      label: "PENDING",
      solidClass: "bg-orange-500 text-white border-orange-600",
      subtleClass: "bg-orange-100 text-orange-900 border-orange-400",
      icon: Clock,
    };
  }
  if (code === "DISABLED") {
    return {
      label: "DISABLED",
      solidClass: "bg-red-600 text-white border-red-700",
      subtleClass: "bg-red-100 text-red-900 border-red-400",
      icon: ShieldAlert,
    };
  }
  return {
    label: code.replace(/_/g, " "),
    solidClass: "bg-amber-500 text-white border-amber-600",
    subtleClass: "bg-amber-100 text-amber-900 border-amber-300",
    icon: ShieldAlert,
  };
}

export function EmploymentStatusChip({
  statusCode,
  workingStatus,
  prominent = false,
  className,
}: {
  statusCode: string | null | undefined;
  workingStatus?: string | null;
  prominent?: boolean;
  className?: string;
}) {
  const spec = employmentStatusVisual(statusCode, workingStatus);
  const Icon = spec.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg border font-bold uppercase tracking-wide shadow-sm",
        prominent ? "px-3.5 py-1.5 text-sm" : "px-2.5 py-1 text-xs",
        prominent ? spec.solidClass : spec.subtleClass,
        className,
      )}
    >
      <Icon className={cn(prominent ? "h-4 w-4" : "h-3.5 w-3.5")} aria-hidden />
      <span>{spec.label}</span>
    </span>
  );
}
