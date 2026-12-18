"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { RecordForm } from "./record-form";
import { ErrorBanner, PageHeader, TableSkeleton, money, useLunchMeta, type LunchRecord } from "./shared";

export function AddRecord() {
  const { data: meta, error, reload } = useLunchMeta();
  const [saved, setSaved] = useState<LunchRecord | null>(null);
  const [formKey, setFormKey] = useState(0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Add lunch amount"
        subtitle="Record the lunch amount for one employee and month. To add many at once, use the Excel import."
        actions={
          meta?.permissions.import ? (
            <Link href="/dashboard/lunch-amount/import" className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Import from Excel
            </Link>
          ) : null
        }
      />
      {saved ? (
        <div className="card flex flex-wrap items-center gap-3 border-emerald-200 bg-emerald-50/60 px-4 py-3" role="status">
          <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden />
          <p className="flex-1 text-sm text-emerald-900">
            Saved {money(saved.lunchAmount)} for {saved.fullName} ({saved.employeeCode}), {saved.periodLabel}.
          </p>
          <Link href={`/dashboard/lunch-amount/records?open=${saved.id}`} className="text-sm font-medium text-emerald-900 underline">
            View record
          </Link>
        </div>
      ) : null}
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      <div className="card max-w-3xl p-5">
        {meta ? (
          <RecordForm
            key={formKey}
            meta={meta}
            record={null}
            onSaved={(r) => {
              setSaved(r);
              setFormKey((k) => k + 1);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        ) : (
          <TableSkeleton rows={5} cols={2} />
        )}
      </div>
    </div>
  );
}
