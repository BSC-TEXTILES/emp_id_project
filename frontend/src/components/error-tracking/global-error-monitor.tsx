"use client";

import { useEffect } from "react";

function sendReport(payload: Record<string, unknown>) {
  try {
    const body = JSON.stringify(payload);
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: "application/json" });
      navigator.sendBeacon("/api/error-tracking/report", blob);
    } else {
      void fetch("/api/error-tracking/report", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body,
        keepalive: true,
      });
    }
  } catch {
    // Never throw from monitor
  }
}

export function GlobalErrorMonitor() {
  useEffect(() => {
    const reported = new Set<string>();
    const sendOnce = (key: string, payload: Record<string, unknown>) => {
      if (reported.has(key)) return;
      reported.add(key);
      if (reported.size > 50) reported.clear();
      sendReport(payload);
    };

    const onWindowError = (event: ErrorEvent) => {
      if (!event.message) return;
      sendOnce(`err:${event.message}:${event.lineno}`, {
        title: `JS Error: ${event.message.slice(0, 140)}`,
        message: event.message,
        category: "FRONTEND",
        severity: "HIGH",
        routePath: window.location.pathname,
        fileName: event.filename || undefined,
        lineNumber: event.lineno || undefined,
        stackTrace: event.error?.stack,
      });
    };

    const onRejection = (event: PromiseRejectionEvent) => {
      const msg = event.reason instanceof Error ? event.reason.message : String(event.reason ?? "Unhandled promise rejection");
      if (!msg || msg.includes("AbortError")) return;
      sendOnce(`rej:${msg}`, {
        title: `Unhandled Rejection: ${msg.slice(0, 140)}`,
        message: msg,
        category: "FRONTEND",
        severity: "MEDIUM",
        routePath: window.location.pathname,
        stackTrace: event.reason instanceof Error ? event.reason.stack : undefined,
      });
    };

    const onResourceError = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (target && target.tagName === "IMG") {
        const src = (target as HTMLImageElement).getAttribute("src") || "";
        if (!src || src.startsWith("data:")) return;
        sendOnce(`img:${src}`, {
          title: `Broken Image: ${src.slice(0, 120)}`,
          message: `Failed to load image ${src}`,
          category: "IMAGE",
          severity: "LOW",
          routePath: window.location.pathname,
          apiEndpoint: src,
        });
      }
    };

    window.addEventListener("error", onWindowError);
    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener("error", onResourceError, true);

    const perfTimer = setTimeout(() => {
      try {
        const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
        if (nav && nav.loadEventEnd > 0 && nav.loadEventEnd > 3000) {
          sendReport({
            metricType: "PAGE_LOAD",
            moduleName: window.location.pathname.split("/")[2] || "app",
            routePath: window.location.pathname,
            durationMs: Math.round(nav.loadEventEnd),
          });
        }
      } catch {
        // ignore
      }
    }, 3500);

    return () => {
      clearTimeout(perfTimer);
      window.removeEventListener("error", onWindowError);
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("error", onResourceError, true);
    };
  }, []);

  return null;
}
