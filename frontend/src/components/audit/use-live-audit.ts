"use client";

import { useEffect, useRef } from "react";

type AuditPush = {
  type: string;
  payload?: { employeeId?: number | null; registrationId?: number | null; eventType?: string; category?: string };
};

/**
 * Calls `onEvent` (debounced) when the server announces a new audit event over
 * the existing SSE connection. `match` narrows to the events a view cares about.
 * The push only says "something changed"; the view re-fetches through the
 * permission-checked API, so no audit data travels over the broadcast.
 */
export function useLiveAudit(onEvent: () => void, match?: (e: AuditPush) => boolean, delayMs = 700) {
  const cb = useRef(onEvent);
  const filter = useRef(match);
  cb.current = onEvent;
  filter.current = match;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handler = (e: Event) => {
      const data = (e as CustomEvent<AuditPush>).detail;
      if (!data || (data.type !== "AUDIT_EVENT" && data.type !== "LIFECYCLE_UPDATED")) return;
      if (filter.current && !filter.current(data)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => cb.current(), delayMs);
    };
    const reconnected = () => cb.current();
    window.addEventListener("bsc:realtime", handler);
    window.addEventListener("bsc:realtime-reconnected", reconnected);
    return () => {
      window.removeEventListener("bsc:realtime", handler);
      window.removeEventListener("bsc:realtime-reconnected", reconnected);
      if (timer) clearTimeout(timer);
    };
  }, [delayMs]);
}
