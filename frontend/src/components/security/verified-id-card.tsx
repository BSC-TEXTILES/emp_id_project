"use client";

import { useState } from "react";
import { BadgeCheck, Building2, Clock, IdCard, MapPin, ShieldAlert, ShieldCheck, UserCheck } from "lucide-react";
import { cn } from "@bsc/backend/lib/utils";
import { WORKING_STATUS_LABEL, type WorkingStatus } from "@bsc/backend/lib/attendance/constants";
import { CardSidePreview } from "@/components/id-card/card-preview";
import { EmploymentStatusChip } from "@/components/employees/employment-status-chip";
import { dateTimeSec, time } from "@/components/attendance/shared";

export type VerifiedCardEmployee = {
  id: number;
  employeeCode: string;
  fullName: string;
  designation: string | null;
  department: string | null;
  section: string | null;
  storeCode: string | null;
  storeName: string | null;
  statusCode: string;
  statusName: string | null;
  photoUrl: string;
  qrVerified?: boolean;
};

export function VerifiedDigitalIdCard({
  employee,
  workingStatus,
  scanMeta,
  attendance,
  scanLocationLabel,
}: {
  employee: VerifiedCardEmployee;
  workingStatus?: WorkingStatus | null;
  scanMeta?: {
    transactionUid?: string;
    module?: string;
    purpose?: string;
    failureReason?: string | null;
    scannedAt?: string;
    scanType?: string;
    verificationStatus?: string;
    scannedByName?: string;
    scannedById?: number;
    locationStatus?: string;
    geo?: { latitude: number; longitude: number; accuracy: number | null } | null;
    device?: string | null;
    ip?: string | null;
  };
  attendance?: { date: string; status: string; checkInAt: string | null; checkOutAt: string | null } | null;
  scanLocationLabel?: string;
}) {
  const [cardSide, setCardSide] = useState<"front" | "back">("front");
  const isBlocked = employee.statusCode !== "ACTIVE";
  const isRedAlert = ["SUSPENDED", "TERMINATED", "DISABLED"].includes(employee.statusCode.toUpperCase());

  return (
    <div className="space-y-4">
      {/* Prominent Security Alert for Terminated / Suspended / Inactive / Disabled */}
      {isBlocked ? (
        <div
          role="alert"
          className={cn(
            "flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-sm font-bold shadow-sm",
            isRedAlert ? "border-red-700 bg-red-600 text-white" : "border-amber-400 bg-amber-100 text-amber-950",
          )}
        >
          <ShieldAlert className="h-6 w-6 shrink-0" />
          <div>
            <p className="text-base uppercase tracking-wide">
              SECURITY NOTICE: EMPLOYEE STATUS IS {employee.statusCode.replace(/_/g, " ")}
            </p>
            <p className={cn("text-xs font-medium", isRedAlert ? "text-red-100" : "text-amber-800")}>
              Do not grant normal active entry. Employment status is read live from HR database.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_auto]">
        {/* Employee Photo + Colour-Coded Status + Verified Profile Details */}
        <div className="space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <img
              src={employee.photoUrl}
              alt={`Registered photograph of ${employee.fullName}`}
              className={cn(
                "mx-auto h-44 w-36 shrink-0 rounded-xl object-cover object-top ring-2 sm:mx-0",
                isRedAlert ? "ring-red-600" : employee.statusCode === "ACTIVE" ? "ring-emerald-500" : "ring-slate-300",
              )}
            />
            <div className="min-w-0 flex-1 space-y-2.5">
              <div>
                <h3 className="text-xl font-bold text-slate-900">{employee.fullName}</h3>
                <p className="font-mono text-sm font-semibold text-brand-700">{employee.employeeCode}</p>
              </div>

              {/* Mandatory colour-coded status directly beside the photo */}
              <div className="flex flex-wrap items-center gap-2">
                <EmploymentStatusChip statusCode={employee.statusCode} workingStatus={workingStatus} prominent />
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ring-1 ring-inset",
                    employee.qrVerified !== false
                      ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
                      : "bg-red-50 text-red-700 ring-red-200",
                  )}
                >
                  {employee.qrVerified !== false ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
                  {employee.qrVerified !== false ? "QR VERIFIED" : "QR NOT ACTIVE"}
                </span>
              </div>

              {workingStatus ? <p className="text-xs text-slate-500">{WORKING_STATUS_LABEL[workingStatus]}</p> : null}

              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-slate-500">Designation</dt>
                <dd className="font-medium text-slate-900">{employee.designation ?? "—"}</dd>
                <dt className="text-slate-500">Department</dt>
                <dd className="font-medium text-slate-900">{employee.department ?? "—"}</dd>
                <dt className="text-slate-500">Section</dt>
                <dd className="font-medium text-slate-900">{employee.section ?? "—"}</dd>
                <dt className="text-slate-500">Assigned store</dt>
                <dd className="font-medium text-slate-900">
                  {employee.storeCode ? `${employee.storeCode} – ${employee.storeName}` : "Not assigned"}
                </dd>
                {attendance ? (
                  <>
                    <dt className="text-slate-500">Today&apos;s log</dt>
                    <dd className="font-mono text-xs tabular-nums text-slate-800">
                      {attendance.status} · In {time(attendance.checkInAt)} · Out {time(attendance.checkOutAt)}
                    </dd>
                  </>
                ) : null}
              </dl>
            </div>
          </div>

          {/* Scan & Audit Transaction Box */}
          {scanMeta ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs text-slate-700">
              <div className="grid gap-2 sm:grid-cols-2">
                {scanMeta.transactionUid ? (
                  <p>
                    <span className="text-slate-500">Transaction ID:</span>{" "}
                    <span className="font-mono font-semibold text-slate-900">{scanMeta.transactionUid}</span>
                  </p>
                ) : null}
                {scanMeta.module ? (
                  <p>
                    <span className="text-slate-500">Module / Purpose:</span>{" "}
                    <span className="font-semibold text-slate-900">{scanMeta.module.replace(/_/g, " ")}</span>
                    {scanMeta.purpose ? <span className="text-slate-500"> ({scanMeta.purpose})</span> : null}
                  </p>
                ) : null}
                {scanMeta.failureReason ? (
                  <p className="sm:col-span-2 text-red-700">
                    <span className="font-semibold">Failure / Alert Reason:</span> {scanMeta.failureReason}
                  </p>
                ) : null}
                {scanMeta.scannedAt ? (
                  <p className="flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    <span className="font-mono tabular-nums">{dateTimeSec(scanMeta.scannedAt)}</span>
                  </p>
                ) : null}
                {scanMeta.scannedByName ? (
                  <p className="flex items-center gap-1">
                    <UserCheck className="h-3.5 w-3.5 text-slate-400" />
                    <span>
                      Guard / Officer: <strong>{scanMeta.scannedByName}</strong>
                      {scanMeta.scannedById ? ` (#${scanMeta.scannedById})` : ""}
                    </span>
                  </p>
                ) : null}
                {scanLocationLabel ? (
                  <p className="flex items-center gap-1">
                    <Building2 className="h-3.5 w-3.5 text-slate-400" />
                    <span>Gate / Store: {scanLocationLabel}</span>
                  </p>
                ) : null}
                {scanMeta.locationStatus ? (
                  <p className="flex items-center gap-1 sm:col-span-2">
                    <MapPin className="h-3.5 w-3.5 text-slate-400" />
                    {scanMeta.geo ? (
                      <span className="font-mono">
                        GPS: {scanMeta.geo.latitude.toFixed(5)}, {scanMeta.geo.longitude.toFixed(5)}
                        {scanMeta.geo.accuracy ? ` (±${scanMeta.geo.accuracy} m)` : ""}
                      </span>
                    ) : (
                      <span>
                        GPS: {scanMeta.locationStatus === "DENIED" ? "Location permission denied" : scanMeta.locationStatus === "OFF" ? "Tracking off" : "Location unavailable"}
                      </span>
                    )}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        {/* Preserved Official BSC Digital Employee ID Card */}
        <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50/60 p-3">
          <div className="mb-2 flex w-full items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <IdCard className="h-3.5 w-3.5 text-brand-700" /> Digital ID Card
            </span>
            <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
              {(["front", "back"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setCardSide(s)}
                  className={cn("rounded px-2 py-0.5 capitalize", cardSide === s ? "bg-brand-700 text-white" : "text-slate-600 hover:text-slate-900")}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <CardSidePreview
            employeeId={employee.id}
            side={cardSide}
            mode="finished"
            scale={0.85}
            alt={`${employee.fullName} Official ID Card (${cardSide})`}
          />
          <p className="mt-2 inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700">
            <BadgeCheck className="h-3 w-3" /> Official BSC Layout · Live DB Sync
          </p>
        </div>
      </div>
    </div>
  );
}
