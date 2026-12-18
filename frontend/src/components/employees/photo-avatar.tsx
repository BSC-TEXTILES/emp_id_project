"use client";

import { useState, useRef, useEffect } from "react";
import { cn } from "@/lib/utils";

export function EmployeePhotoAvatar({
  employeeId,
  fullName,
  hasPhoto,
  className,
}: {
  employeeId: number;
  fullName: string;
  hasPhoto: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  // 0 until a realtime photo update arrives: a Date.now() initial value differs
  // between the server and client render and causes a hydration mismatch.
  const [cacheBuster, setCacheBuster] = useState<number>(0);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    function onRealtime(e: Event) {
      const custom = e as CustomEvent<{ type: string; payload: { id?: number; timestamp?: number } }>;
      if (custom.detail?.type === "EMPLOYEE_PHOTO_UPDATED" && custom.detail?.payload?.id === employeeId) {
        setFailed(false);
        setCacheBuster(custom.detail.payload.timestamp ?? Date.now());
      }
    }
    window.addEventListener("bsc:realtime", onRealtime);
    return () => window.removeEventListener("bsc:realtime", onRealtime);
  }, [employeeId]);

  useEffect(() => {
    if (imgRef.current && imgRef.current.complete) {
      if (imgRef.current.naturalWidth <= 1 || imgRef.current.naturalHeight <= 1) {
        setFailed(true);
      }
    }
  }, [employeeId, cacheBuster]);

  const initials =
    fullName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "?";

  if (!hasPhoto || failed) {
    return (
      <div
        className={cn(
          "flex h-28 w-24 items-center justify-center rounded-xl border-4 border-white bg-brand-50 text-xl font-bold text-brand-700 shadow-raised",
          className,
        )}
      >
        {initials}
      </div>
    );
  }

  return (
     
    <img
      ref={imgRef}
      src={`/api/employees/${employeeId}/photo?t=${cacheBuster}`}
      alt={fullName}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      onLoad={(e) => {
        if (e.currentTarget.naturalWidth <= 1 || e.currentTarget.naturalHeight <= 1) {
          setFailed(true);
        }
      }}
      className={cn(
        "h-28 w-24 rounded-xl border-4 border-white bg-slate-100 object-cover shadow-raised",
        className,
      )}
    />
  );
}
