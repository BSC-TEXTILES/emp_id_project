"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { AlertCircle, CheckCircle2, ChevronDown, Clock, Eye, EyeOff, KeyRound, Lock, Mail, Search, UserPlus, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { useI18n } from "@/components/i18n/i18n-provider";
import { captureLoginLocation } from "@/lib/audit-client";

export type DemoAccount = {
  role: string;
  access: string;
  email: string;
  password: string;
};

/** Only allow in-app absolute paths; rejects `//evil.com` and backslashes. */
function safeRedirect(target: string | null): string {
  if (!target || !target.startsWith("/") || target.startsWith("//") || target.includes("\\")) {
    return "/dashboard";
  }
  return target;
}

export function LoginForm({ demoAccounts = [] }: { demoAccounts?: DemoAccount[] }) {
  const router = useRouter();
  const search = useSearchParams();
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showDemo, setShowDemo] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Public application tracking
  const [trackQuery, setTrackQuery] = useState("");
  const [tracking, setTracking] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [trackResult, setTrackResult] = useState<{
    type: string;
    trackingId: string | null;
    employeeCode: string | null;
    applicantName: string | null;
    location: string | null;
    department: string | null;
    status: string;
    remarks: string | null;
    submittedAt: string;
    reviewedAt: string | null;
  } | null>(null);

  async function onTrack(e: React.FormEvent) {
    e.preventDefault();
    const q = trackQuery.trim();
    if (q.length < 3) {
      setTrackError("Enter Employee ID or Tracking ID (min 3 characters).");
      setTrackResult(null);
      return;
    }
    setTracking(true);
    setTrackError(null);
    setTrackResult(null);
    try {
      const res = await fetch(`/api/public/track?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not check application status.");
      if (!data.found) {
        setTrackError(data.message || "No application or employee found for that ID.");
      } else {
        setTrackResult(data.result);
      }
    } catch (err) {
      setTrackError(err instanceof Error ? err.message : "Failed to track application.");
    } finally {
      setTracking(false);
    }
  }

  function fillAccount(account: DemoAccount) {
    setEmail(account.email);
    setPassword(account.password);
    setError(null);
    setShowPassword(false);
    document.getElementById("password")?.focus();
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError(t("login.invalid"));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({
          email: trimmedEmail,
          password,
          qrToken: search.get("qr")?.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? t("login.failed"));
        return;
      }
      await Promise.race([
        captureLoginLocation(),
        new Promise((resolve) => setTimeout(resolve, 4500)),
      ]);
      const perms: string[] = Array.isArray(data.user?.permissions) ? data.user.permissions : [];
      const isEmployeeOnly =
        data.user?.role === "EMPLOYEE" ||
        (perms.includes("employee.self_service") && !perms.includes("dashboard.view") && !perms.includes("employees.view"));
      const nextParam = search.get("next");
      const defaultDest = isEmployeeOnly
        ? "/employee/portal?tab=idcard"
        : typeof data.qrEmployeePath === "string" && data.qrEmployeePath
          ? data.qrEmployeePath
          : search.get("source") === "id_card" && perms.includes("employee.self_service")
            ? "/employee/portal?tab=idcard"
            : "/dashboard";
      router.replace(isEmployeeOnly ? "/employee/portal?tab=idcard" : nextParam ? safeRedirect(nextParam) : defaultDest);
      router.refresh();
    } catch {
      setError(t("login.networkError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {search.get("source") === "id_card" ? (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs text-blue-900">
          <p className="font-semibold">BSC Employee ID Card Login</p>
          <p className="mt-0.5 text-blue-700">Sign in with your registered mobile number (or Employee ID / Email) and password to view your dashboard &amp; digital ID card.</p>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <Field
        label={search.get("source") === "id_card" ? "Mobile Number / Employee ID / Email" : "Email, Mobile Number, or Employee ID"}
        required
        htmlFor="email"
      >
        <div className="relative">
          <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            id="email"
            type="text"
            autoComplete="username"
            inputMode={search.get("source") === "id_card" ? "tel" : "text"}
            autoCapitalize="none"
            spellCheck={false}
            placeholder={search.get("source") === "id_card" ? "e.g. 9876543210 or BSC0004" : "Mobile number, Employee ID, or email"}
            className="pl-9"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={loading}
            required
          />
        </div>
      </Field>

      <Field label={t("login.password")} required htmlFor="password">
        <div className="relative">
          <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            id="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder={t("login.password")}
            className="pl-9 pr-10"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading}
            required
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-slate-400 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")}
            aria-pressed={showPassword}
            tabIndex={0}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </Field>

      <Button type="submit" className="w-full" size="lg" loading={loading} disabled={loading}>
        {t("login.signInCta")}
      </Button>

      {demoAccounts.length > 0 ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50/70">
          <button
            type="button"
            onClick={() => setShowDemo((v) => !v)}
            aria-expanded={showDemo}
            aria-controls="demo-logins"
            className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
          >
            <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <KeyRound className="h-3.5 w-3.5" />
              {t("login.demoTitle")}
            </span>
            <ChevronDown
              className={`h-4 w-4 text-slate-400 transition-transform ${showDemo ? "rotate-180" : ""}`}
            />
          </button>

          {showDemo ? (
            <div id="demo-logins" className="space-y-2 border-t border-slate-200 px-3 py-3">
              <p className="text-xs text-slate-500">{t("login.demoHint")}</p>
              <ul className="space-y-2">
                {demoAccounts.map((account) => (
                  <li
                    key={account.email}
                    className="rounded-md border border-slate-200 bg-white px-3 py-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-800">{account.role}</p>
                        <p className="text-[11px] text-slate-500">{account.access}</p>
                        <p className="mt-1 truncate font-mono text-xs text-slate-700">{account.email}</p>
                        <p className="truncate font-mono text-xs text-slate-500">{account.password}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => fillAccount(account)}
                        disabled={loading}
                        className="shrink-0 rounded-md border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800 transition hover:bg-brand-100 disabled:opacity-50"
                      >
                        {t("login.demoUse")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] leading-snug text-slate-400">{t("login.demoNote")}</p>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="relative py-2 text-center">
        <span className="relative z-10 bg-white px-3 text-xs font-medium uppercase tracking-wide text-slate-400">
          {t("login.employeeSelfRegistration")}
        </span>
        <span className="absolute left-0 top-1/2 h-px w-full bg-slate-200" />
      </div>

      <Link
        href="/register"
        className="flex w-full items-center justify-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm font-semibold text-brand-800 transition hover:bg-brand-100"
      >
        <UserPlus className="h-4 w-4" />
        {t("login.register")}
      </Link>
      <p className="text-center text-xs text-slate-500">{t("login.registrationNote")}</p>
    </form>

    <div className="mt-5 space-y-3">
      <div className="relative py-1 text-center">
        <span className="relative z-10 bg-white px-3 text-xs font-medium uppercase tracking-wide text-slate-400">
          Track Application
        </span>
        <span className="absolute left-0 top-1/2 h-px w-full bg-slate-200" />
      </div>

      <form onSubmit={onTrack} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <Input
            value={trackQuery}
            onChange={(e) => setTrackQuery(e.target.value)}
            placeholder="Employee ID or Tracking ID (e.g. REG-... / BSC0004)"
            className="pl-9 text-xs"
            aria-label="Employee ID or Tracking ID"
          />
        </div>
        <Button type="submit" variant="outline" loading={tracking} className="shrink-0">
          Track
        </Button>
      </form>

      {trackError ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{trackError}</span>
        </div>
      ) : null}

      {trackResult ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-slate-900">{trackResult.applicantName?.toUpperCase() ?? "—"}</span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                ["APPROVED", "ACTIVE", "SELECTED", "JOINED"].includes(trackResult.status)
                  ? "bg-emerald-100 text-emerald-800"
                  : trackResult.status === "REJECTED"
                    ? "bg-rose-100 text-rose-800"
                    : "bg-amber-100 text-amber-800"
              }`}
            >
              {["APPROVED", "ACTIVE", "SELECTED", "JOINED"].includes(trackResult.status) ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : trackResult.status === "REJECTED" ? (
                <XCircle className="h-3 w-3" />
              ) : (
                <Clock className="h-3 w-3" />
              )}
              {trackResult.status}
            </span>
          </div>
          <div className="text-[11px] text-slate-600">
            <span>{trackResult.type}</span>
            {trackResult.trackingId ? (
              <>
                {" "}· Tracking ID: <span className="font-mono font-semibold">{trackResult.trackingId}</span>
              </>
            ) : null}
            {trackResult.employeeCode ? (
              <>
                {" "}· Emp ID: <span className="font-mono font-semibold text-brand-700">{trackResult.employeeCode}</span>
              </>
            ) : null}
          </div>
          {(trackResult.location || trackResult.department) ? (
            <div className="text-[11px] text-slate-500">
              {[trackResult.location, trackResult.department].filter(Boolean).join(" · ")}
            </div>
          ) : null}
          <div className="text-[11px] text-slate-500">
            Submitted: {new Date(trackResult.submittedAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}
            {trackResult.reviewedAt
              ? ` · Reviewed: ${new Date(trackResult.reviewedAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}`
              : ""}
          </div>
          {trackResult.remarks ? (
            <div className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] text-rose-700">
              Remarks: {trackResult.remarks}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
    </>
  );
}
