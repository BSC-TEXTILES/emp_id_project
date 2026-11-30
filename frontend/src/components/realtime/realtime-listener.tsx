"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

export function RealtimeListener() {
  const router = useRouter();
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    let active = true;

    function connect() {
      if (!active) return;

      try {
        const es = new EventSource("/api/events");
        esRef.current = es;

        es.onmessage = (event) => {
          if (!active) return;
          try {
            const data = JSON.parse(event.data);
            if (!data || data.type === "PING" || data.type === "CONNECTED") return;

            // 1. Dispatch custom DOM event for micro-components (avatars, widgets)
            window.dispatchEvent(new CustomEvent("bsc:realtime", { detail: data }));

            // 2. Refresh Next.js Server Components for live data synchronization
            router.refresh();

            // 3. User feedback
            if (data.type === "EMPLOYEE_CREATED") {
              toast.info(`New employee registered: ${data.payload?.fullName || ""} (${data.payload?.employeeCode || ""})`);
            } else if (data.type === "REGISTRATION_CREATED") {
              toast.info(`New pending registration: ${data.payload?.fullName || ""} (${data.payload?.referenceNo || ""})`);
            }
          } catch {
            // Ignore non-json chunks
          }
        };

        es.onerror = () => {
          es.close();
          esRef.current = null;
          if (active) {
            // Reconnect after 3 seconds
            reconnectTimeoutRef.current = setTimeout(connect, 3000);
          }
        };
      } catch {
        if (active) {
          reconnectTimeoutRef.current = setTimeout(connect, 5000);
        }
      }
    }

    connect();

    return () => {
      active = false;
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
      if (esRef.current) esRef.current.close();
    };
  }, [router]);

  return null;
}
