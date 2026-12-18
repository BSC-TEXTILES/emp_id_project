"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertCircle, RotateCcw, Home } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Application error:", error);
    if (error?.digest) {
      console.error("Error digest:", error.digest);
    }
    try {
      void fetch("/api/error-tracking/report", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({
          title: `Render Error: ${(error?.message || "Unknown").slice(0, 140)}`,
          message: error?.message || "Server or React render error",
          category: "FRONTEND",
          severity: "CRITICAL",
          routePath: typeof window !== "undefined" ? window.location.pathname : undefined,
          correlationId: error?.digest,
          stackTrace: error?.stack,
        }),
      }).catch(() => undefined);
    } catch {
      // ignore
    }
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas p-4">
      <div className="max-w-md w-full bg-white rounded-3xl shadow-overlay p-8 text-center border border-slate-200">
        <div className="w-16 h-16 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
          <AlertCircle className="w-8 h-8" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Something went wrong</h1>
        <p className="text-sm text-slate-500 mt-2">
          An unexpected error occurred while loading this page. Please try again.
        </p>
        {error?.digest ? (
          <p className="mt-3 font-mono text-[11px] text-slate-400 bg-slate-100 py-1 px-2 rounded inline-block">
            Digest: {error.digest}
          </p>
        ) : null}
        <div className="mt-6 flex justify-center gap-3">
          <Button onClick={() => reset()} variant="outline">
            <RotateCcw className="w-4 h-4 mr-1.5" />
            Try Again
          </Button>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
          >
            <Home className="w-4 h-4" />
            Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
