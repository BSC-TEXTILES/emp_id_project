"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Wifi, WifiOff } from "lucide-react";

export function RealtimeListener() {
  const router = useRouter();
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const retryCountRef = useRef(0);
  const processedEventIdsRef = useRef<Set<string>>(new Set());
  const [status, setStatus] = useState<"connected" | "reconnecting" | "offline">("reconnecting");

  useEffect(() => {
    let active = true;

    function connect() {
      if (!active) return;

      try {
        if (esRef.current) {
          esRef.current.close();
        }

        const es = new EventSource("/api/events");
        esRef.current = es;

        es.onopen = () => {
          if (!active) return;
          // After a dropped connection, live views re-fetch what they may have missed.
          if (retryCountRef.current > 0) window.dispatchEvent(new CustomEvent("bsc:realtime-reconnected"));
          retryCountRef.current = 0;
          setStatus("connected");
        };

        es.onmessage = (event) => {
          if (!active) return;
          try {
            const data = JSON.parse(event.data);
            if (!data || data.type === "PING" || data.type === "CONNECTED") return;

            // Duplicate Event Prevention using rolling event ID cache
            if (data.id) {
              if (processedEventIdsRef.current.has(data.id)) {
                return; // Duplicate event skipped
              }
              processedEventIdsRef.current.add(data.id);
              if (processedEventIdsRef.current.size > 500) {
                // Prune old event IDs
                const it = processedEventIdsRef.current.values();
                for (let i = 0; i < 100; i++) {
                  const val = it.next().value;
                  if (val) processedEventIdsRef.current.delete(val);
                }
              }
            }

            // 1. Dispatch custom DOM event for micro-components (avatars, widgets, metrics)
            window.dispatchEvent(new CustomEvent("bsc:realtime", { detail: data }));

            // Audit pushes only tell audit views to re-fetch; they do not reload pages.
            if (data.type === "AUDIT_EVENT") return;

            // 2. Automatically refresh Next.js Server Components without manual reload
            router.refresh();

            // 3. User notification toasts for key business actions
            switch (data.type) {
              case "EMPLOYEE_CREATED":
                toast.info(`New employee registered: ${data.payload?.fullName || ""} (${data.payload?.employeeCode || ""})`);
                break;
              case "EMPLOYEE_UPDATED":
                toast.info(`Employee profile updated: ${data.payload?.fullName || ""}`);
                break;
              case "REGISTRATION_CREATED":
                toast.info(`New pending registration: ${data.payload?.fullName || ""} (${data.payload?.referenceNo || ""})`);
                break;
              case "LIFECYCLE_UPDATED":
                if (data.payload?.eventType === "MANAGEMENT_REJECTED") {
                  toast.error(`Management rejected ${data.payload?.fullName || ""} (${data.payload?.employeeCode || ""})`);
                } else {
                  toast.info(`${String(data.payload?.eventType || "").replace(/_/g, " ").toLowerCase()}: ${data.payload?.fullName || ""} (${data.payload?.employeeCode || ""})`);
                }
                break;
              case "REGISTRATION_STATUS_CHANGED":
                if (data.payload?.status === "REJECTED") {
                  toast.error(`Registration ${data.payload?.referenceNo || ""} was rejected`);
                } else if (data.payload?.status === "APPROVED") {
                  toast.success(`Registration ${data.payload?.referenceNo || ""} was approved`);
                }
                break;
              case "REGISTRATION_RESTORED":
                toast.success(`Registration ${data.payload?.referenceNo || ""} was restored for reconsideration`);
                break;
              case "LOAN_STATUS_CHANGED":
                toast.info(`Loan status updated: ${data.payload?.referenceNo || ""}`);
                break;
              case "ATTENDANCE_ALERT":
                toast.warning(data.payload?.title || "New attendance alert");
                break;
            }
          } catch {
            // Ignore non-json chunks
          }
        };

        es.onerror = () => {
          if (esRef.current) {
            esRef.current.close();
            esRef.current = null;
          }
          if (active) {
            setStatus("reconnecting");
            // Exponential backoff up to 30s; avoid tight loops on QUIC/proxy resets
            const backoff = Math.min(30000, 1500 * Math.pow(2, retryCountRef.current));
            retryCountRef.current++;
            if (typeof document !== "undefined" && document.hidden) return;
            reconnectTimeoutRef.current = setTimeout(connect, backoff);
          }
        };
      } catch {
        if (active) {
          setStatus("offline");
          reconnectTimeoutRef.current = setTimeout(connect, 5000);
        }
      }
    }

    connect();

    // Reconnect immediately when browser comes back online or tab becomes visible
    const handleOnline = () => {
      retryCountRef.current = 0;
      connect();
    };
    const handleOffline = () => {
      setStatus("offline");
    };
    const handleVisibility = () => {
      if (!document.hidden && !esRef.current && active) {
        retryCountRef.current = 0;
        connect();
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      active = false;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
      if (esRef.current) esRef.current.close();
    };
  }, [router]);

  return (
    <div
      className="fixed bottom-3 right-3 z-50 flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/90 px-2.5 py-1 text-[11px] font-medium text-slate-600 shadow-sm backdrop-blur-sm transition-all"
      title={
        status === "connected"
          ? "Real-time Live Sync active"
          : status === "reconnecting"
          ? "Reconnecting real-time stream..."
          : "Offline - checking network"
      }
    >
      <span
        className={`inline-block h-2 w-2 rounded-full ${
          status === "connected"
            ? "bg-emerald-500 animate-pulse"
            : status === "reconnecting"
            ? "bg-amber-500 animate-ping"
            : "bg-rose-500"
        }`}
      />
      <span className="hidden sm:inline">
        {status === "connected" ? "Live" : status === "reconnecting" ? "Syncing" : "Offline"}
      </span>
      {status === "connected" ? (
        <Wifi className="h-3 w-3 text-emerald-600" />
      ) : (
        <WifiOff className="h-3 w-3 text-amber-600" />
      )}
    </div>
  );
}
