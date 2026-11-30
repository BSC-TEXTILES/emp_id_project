"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { AlertCircle, ChevronDown, Eye, EyeOff, KeyRound, Lock, Mail, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { useI18n } from "@/components/i18n/i18n-provider";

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
        body: JSON.stringify({ email: trimmedEmail, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? t("login.failed"));
        return;
      }
      router.replace(safeRedirect(search.get("next")));
      router.refresh();
    } catch {
      setError(t("login.networkError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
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

      <Field label={t("login.email")} required htmlFor="email">
        <div className="relative">
          <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            id="email"
            type="email"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="name@bsctextiles.com"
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
  );
}
