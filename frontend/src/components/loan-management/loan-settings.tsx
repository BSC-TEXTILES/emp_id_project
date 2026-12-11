"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { apiSend, dateTime, ErrorBanner, Notice, PageHeader, Skeleton, useLoanData } from "./shared";

type Setting = { key: string; label: string; type: "integer" | "boolean"; min: number | null; max: number | null; description: string | null; value: number | boolean; updatedAt: string | null };
type Data = { canManage: boolean; settings: Setting[] };

const HELP: Record<string, string> = {
  reminder_days_before: "Employees appear in “Due soon” and a reminder notification is sent this many days before the EMI date.",
  overdue_grace_days: "Days after the due date before an unpaid EMI counts as overdue.",
  monthly_upload_due_day: "If last month's Excel sheet is not imported by this day, admins get a “Monthly upload missing” alert.",
  allow_new_loans_from_import: "When an imported row has a loan amount for an employee without a matching loan, create the loan.",
  allow_emi_update_from_import: "When an imported row has a different EMI for an interest-free loan, reschedule the remaining installments.",
  allow_multiple_active_loans: "Allow an employee to have more than one active loan at the same time.",
  import_max_rows: "Upper limit of rows accepted in one Excel upload.",
};

export function LoanSettings() {
  const { data, error, loading, reload } = useLoanData<Data>("/api/loan-recovery/settings", []);
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setValues(Object.fromEntries(data.settings.map((s) => [s.key, s.type === "boolean" ? Boolean(s.value) : String(s.value)])));
  }, [data]);

  const changed = data ? data.settings.filter((s) => String(values[s.key]) !== String(s.value)) : [];

  async function save() {
    setSaving(true);
    try {
      await apiSend("/api/loan-recovery/settings", "PUT", { values: Object.fromEntries(changed.map((s) => [s.key, values[s.key]])) });
      toast.success("Loan settings saved");
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Loan Settings" subtitle="Rules for due reminders, overdue detection and the monthly Excel import. Every change is audited." />
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {data && !data.canManage ? <Notice>Only a Super Admin can change these settings. You can view the current values.</Notice> : null}
      <Card>
        <CardHeader title="Recovery rules" />
        <CardBody>
          {!data && loading ? (
            <div className="space-y-4">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : data ? (
            <div className="divide-y divide-slate-100">
              {data.settings.map((s) => (
                <div key={s.key} className="flex flex-wrap items-center justify-between gap-4 py-4">
                  <div className="min-w-0 max-w-xl">
                    <label htmlFor={s.key} className="text-sm font-medium text-slate-900">
                      {s.label}
                    </label>
                    <p className="text-xs text-slate-500">{HELP[s.key] ?? s.description}</p>
                    {s.updatedAt ? <p className="text-[11px] text-slate-400">Last changed {dateTime(s.updatedAt)}</p> : null}
                  </div>
                  {s.type === "boolean" ? (
                    <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                      <input
                        id={s.key}
                        type="checkbox"
                        className="h-4 w-4"
                        disabled={!data.canManage}
                        checked={Boolean(values[s.key])}
                        onChange={(e) => setValues((v) => ({ ...v, [s.key]: e.target.checked }))}
                      />
                      {values[s.key] ? "On" : "Off"}
                    </label>
                  ) : (
                    <Input
                      id={s.key}
                      type="number"
                      className="w-28"
                      min={s.min ?? undefined}
                      max={s.max ?? undefined}
                      disabled={!data.canManage}
                      value={String(values[s.key] ?? "")}
                      onChange={(e) => setValues((v) => ({ ...v, [s.key]: e.target.value }))}
                    />
                  )}
                </div>
              ))}
            </div>
          ) : null}
          {data?.canManage ? (
            <div className="flex justify-end gap-2 pt-4">
              <Button variant="outline" disabled={!changed.length} onClick={() => setValues(Object.fromEntries(data.settings.map((s) => [s.key, s.type === "boolean" ? Boolean(s.value) : String(s.value)])))}>
                Reset
              </Button>
              <Button loading={saving} disabled={!changed.length} onClick={save}>
                Save {changed.length ? `(${changed.length})` : ""}
              </Button>
            </div>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
