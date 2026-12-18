"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@bsc/backend/lib/utils";
import { todayIst, type DateMode } from "@bsc/backend/lib/date";
import { Button } from "@/components/ui/button";
import { DateModeField } from "@/components/ui/date-mode-field";
import { DynamicMasterSelect } from "@/components/ui/dynamic-master-select";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { RECORD_STATUSES } from "@bsc/backend/lib/lunch/constants";
import { ApiError, EmployeeAvatar, MONTH_NAMES, RECORD_STATUS_LABEL, apiGet, apiSend, money, toRupees, yearOptions, type LunchMeta, type LunchRecord } from "./shared";

type EmployeeOption = {
  id: number;
  employeeCode: string;
  fullName: string;
  statusCode: string;
  locationId: number | null;
  locationCode: string | null;
  locationName: string | null;
  departmentName: string | null;
  designationName: string | null;
  hasPhoto: boolean;
};

function EmployeeSearch({
  value,
  onChange,
  locations,
  error,
}: {
  value: EmployeeOption | null;
  onChange: (e: EmployeeOption | null) => void;
  locations: { id: number; code: string; name: string }[];
  error?: string;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<EmployeeOption[]>([]);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCode, setNewCode] = useState("");
  const [newLocationId, setNewLocationId] = useState("");
  const [newMobile, setNewMobile] = useState("");
  const [creating, setCreating] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function close(e: MouseEvent) {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const t = setTimeout(() => {
      setLoading(true);
      apiGet<{ employees: EmployeeOption[] }>(`/api/lunch/employees?q=${encodeURIComponent(q.trim())}`, controller.signal)
        .then((r) => setResults(r.employees))
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }, 250);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [q, open]);

  async function quickCreateEmployee() {
    const trimmed = newName.trim();
    if (trimmed.length < 2) {
      toast.error("Enter the employee's full name");
      return;
    }
    setCreating(true);
    try {
      const res = await apiSend<{ employee: EmployeeOption }>("/api/lunch/employees", "POST", {
        fullName: trimmed,
        employeeCode: newCode.trim() || null,
        locationId: newLocationId ? Number(newLocationId) : null,
        mobile: newMobile.trim() || null,
      });
      toast.success(`Added ${res.employee.fullName} (${res.employee.employeeCode}) to employee master`);
      onChange(res.employee);
      setAdding(false);
      setOpen(false);
      setQ("");
      setNewName("");
      setNewCode("");
      setNewMobile("");
    } catch (err) {
      toast.error((err as ApiError).message || "Could not add employee");
    } finally {
      setCreating(false);
    }
  }

  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-slate-300 bg-white px-3 py-2">
        <EmployeeAvatar employee={value} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-900">{value.fullName}</p>
          <p className="truncate text-xs text-slate-500">
            {value.employeeCode} · {value.locationName ?? "No location"} · {value.departmentName ?? "No department"} · {value.designationName ?? "No designation"}
          </p>
        </div>
        <button type="button" onClick={() => onChange(null)} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Change employee">
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }
  return (
    <div ref={box} className="relative">
      <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
      <Input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Search by employee name or ID"
        aria-label="Search employee"
        aria-invalid={!!error}
        className={cn("pl-9", error && "border-red-400")}
      />
      {open ? (
        <div className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-overlay" role="listbox">
          {loading && !results.length ? (
            <p className="flex items-center gap-2 px-3 py-3 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Searching…
            </p>
          ) : results.length ? (
            results.map((e) => (
              <button
                type="button"
                key={e.id}
                role="option"
                aria-selected={false}
                onClick={() => {
                  onChange(e);
                  setOpen(false);
                  setQ("");
                }}
                className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50"
              >
                <EmployeeAvatar employee={e} size="sm" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-slate-900">{e.fullName}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {e.employeeCode} · {e.locationName ?? "No location"}
                    {e.statusCode !== "ACTIVE" ? ` · ${e.statusCode.toLowerCase()}` : ""}
                  </span>
                </span>
              </button>
            ))
          ) : (
            <p className="px-3 py-3 text-sm text-slate-500">No employees found in the employee master</p>
          )}
          <div className="border-t border-slate-100 bg-slate-50/70 p-2">
            {!adding ? (
              <button
                type="button"
                onClick={() => {
                  setAdding(true);
                  setNewName(q.trim());
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-semibold text-brand-700 hover:bg-brand-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {q.trim() ? `Add "${q.trim()}" as new employee` : "Add new employee by name"}
              </button>
            ) : (
              <div className="space-y-2 p-1">
                <p className="text-xs font-semibold text-slate-800">Quick add employee to database</p>
                <Input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Full name *"
                  className="h-8 text-xs"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <Input
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder="Employee ID (auto if blank)"
                    className="h-8 text-xs"
                  />
                  <Select
                    value={newLocationId}
                    onChange={(e) => setNewLocationId(e.target.value)}
                    className="h-8 text-xs"
                  >
                    <option value="">Location (optional)</option>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.code} · {l.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <Input
                  value={newMobile}
                  onChange={(e) => setNewMobile(e.target.value)}
                  placeholder="Mobile (optional)"
                  className="h-8 text-xs"
                />
                <div className="flex justify-end gap-1.5">
                  <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>
                    Cancel
                  </Button>
                  <Button type="button" size="sm" loading={creating} onClick={() => void quickCreateEmployee()}>
                    Save employee
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

type FormState = {
  periodYear: string;
  periodMonth: string;
  lunchAmount: string;
  eligibleDays: string;
  amountPaid: string;
  remarks: string;
  brand: string;
  recordDate: string;
  dateMode: DateMode;
  locationId: string;
  status: string;
  extraData: Record<string, string>;
};

function initialState(record: LunchRecord | null, today: { year: number; month: number }): FormState {
  return {
    periodYear: String(record?.periodYear ?? today.year),
    periodMonth: String(record?.periodMonth ?? today.month),
    lunchAmount: toRupees(record?.lunchAmount),
    eligibleDays: record?.eligibleDays === null || record?.eligibleDays === undefined ? "" : String(record.eligibleDays),
    amountPaid: toRupees(record?.amountPaid),
    remarks: record?.remarks ?? "",
    brand: record?.extraData?.brand ? String(record.extraData.brand) : "",
    recordDate: record?.recordDate ?? todayIst(),
    dateMode: record ? "MANUAL" : "AUTO",
    locationId: record?.locationId ? String(record.locationId) : "",
    status: record?.status === "ON_HOLD" ? "ON_HOLD" : "AUTO",
    extraData: Object.fromEntries(Object.entries(record?.extraData ?? {}).map(([k, v]) => [k, String(v)])),
  };
}

export function RecordForm({
  meta,
  record,
  onSaved,
  onCancel,
}: {
  meta: LunchMeta;
  record: LunchRecord | null;
  onSaved: (record: LunchRecord) => void;
  onCancel?: () => void;
}) {
  const now = new Date();
  const today = { year: now.getFullYear(), month: now.getMonth() + 1 };
  const [employee, setEmployee] = useState<EmployeeOption | null>(
    record
      ? {
          id: record.employeeId,
          employeeCode: record.employeeCode,
          fullName: record.fullName,
          statusCode: record.employeeStatus,
          locationId: record.locationId,
          locationCode: record.locationCode,
          locationName: record.locationName,
          departmentName: record.departmentName,
          designationName: record.designationName,
          hasPhoto: record.hasPhoto,
        }
      : null,
  );
  const [form, setForm] = useState<FormState>(() => initialState(record, today));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [conflictId, setConflictId] = useState<number | null>(null);
  const settings = meta.settings;
  const set = (p: Partial<FormState>) => setForm((f) => ({ ...f, ...p }));

  const lunch = Number(form.lunchAmount);
  const paid = form.amountPaid === "" ? null : Number(form.amountPaid);
  const remaining = form.amountPaid !== "" && Number.isFinite(lunch) && Number.isFinite(paid) ? lunch - (paid ?? 0) : null;
  const suggested = settings.dailyRate > 0 && form.eligibleDays !== "" ? Number(form.eligibleDays) * settings.dailyRate : null;
  const years = useMemo(() => yearOptions(meta), [meta]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const fieldErrors: Record<string, string> = {};
    if (!employee) fieldErrors.employeeId = "Select an employee";
    if (form.lunchAmount.trim() === "" || !Number.isFinite(lunch)) fieldErrors.lunchAmount = "Enter the lunch amount";
    else if (lunch < 0) fieldErrors.lunchAmount = "Amount cannot be negative";
    if (paid !== null && (!Number.isFinite(paid) || paid < 0)) fieldErrors.amountPaid = "Enter a valid amount";
    else if (paid !== null && Number.isFinite(lunch) && paid > lunch) fieldErrors.amountPaid = "Cannot be more than the lunch amount";
    if (form.eligibleDays !== "" && !/^\d+$/.test(form.eligibleDays)) fieldErrors.eligibleDays = "Enter a whole number";
    setErrors(fieldErrors);
    if (Object.keys(fieldErrors).length) return;

    const body = {
      employeeId: employee!.id,
      periodYear: Number(form.periodYear),
      periodMonth: Number(form.periodMonth),
      lunchAmount: lunch,
      eligibleDays: form.eligibleDays === "" ? null : Number(form.eligibleDays),
      amountPaid: paid,
      remarks: form.remarks.trim() || null,
      recordDate: form.recordDate || null,
      dateMode: form.dateMode,
      locationId: form.locationId ? Number(form.locationId) : null,
      status: form.status,
      extraData:
        settings.customFields.length || form.brand.trim()
          ? { ...form.extraData, ...(form.brand.trim() ? { brand: form.brand.trim() } : {}) }
          : null,
      ...(record ? { version: record.version } : {}),
    };
    setSaving(true);
    setConflictId(null);
    try {
      if (record) {
        const res = await apiSend<{ record: LunchRecord; changedFields: string[] }>(`/api/lunch/records/${record.id}`, "PUT", body);
        toast.success(res.changedFields.length ? "Lunch record updated" : "No changes to save");
        onSaved(res.record);
      } else {
        const res = await apiSend<{ record: LunchRecord }>("/api/lunch/records", "POST", body);
        toast.success(`Lunch amount saved for ${res.record.fullName} (${res.record.periodLabel})`);
        onSaved(res.record);
      }
    } catch (error) {
      const err = error as ApiError;
      const details = err.details as { fieldErrors?: Record<string, string>; existingId?: number } | undefined;
      if (details?.fieldErrors) setErrors(details.fieldErrors);
      if (details?.existingId) setConflictId(details.existingId);
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Field label="Employee" required error={errors.employeeId}>
        <EmployeeSearch
          value={employee}
          locations={meta.locations}
          onChange={(e) => {
            setEmployee(e);
            setErrors((x) => ({ ...x, employeeId: "" }));
          }}
          error={errors.employeeId}
        />
      </Field>
      {record && employee && employee.id !== record.employeeId ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">This record will move to {employee.fullName}. The change is kept in the record history.</p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Month" required error={errors.periodMonth}>
          <div className="flex gap-2">
            <Select aria-label="Month" value={form.periodMonth} onChange={(e) => set({ periodMonth: e.target.value })}>
              {MONTH_NAMES.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </Select>
            <Select aria-label="Year" value={form.periodYear} onChange={(e) => set({ periodYear: e.target.value })}>
              {[...new Set([...years, Number(form.periodYear)])].sort((a, b) => b - a).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </div>
        </Field>
        <Field label="Location" hint="Defaults to the employee's location in the employee master" error={errors.locationId}>
          <Select value={form.locationId} onChange={(e) => set({ locationId: e.target.value })}>
            <option value="">{employee?.locationName ? `Employee location (${employee.locationName})` : "Employee location"}</option>
            {meta.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.code} · {l.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Lunch amount (₹)" required error={errors.lunchAmount} hint={suggested !== null ? `Suggested from ${form.eligibleDays} day(s) × ₹${settings.dailyRate}: ₹${suggested.toLocaleString("en-IN")}` : undefined}>
          <div className="flex gap-2">
            <Input type="number" inputMode="decimal" min={0} step="0.01" value={form.lunchAmount} onChange={(e) => set({ lunchAmount: e.target.value })} aria-invalid={!!errors.lunchAmount} />
            {suggested !== null && String(suggested) !== form.lunchAmount ? (
              <Button type="button" variant="outline" size="sm" className="h-10 shrink-0" onClick={() => set({ lunchAmount: String(suggested) })}>
                Use
              </Button>
            ) : null}
          </div>
        </Field>
        <Field label="Eligible days" required={settings.requireEligibleDays} error={errors.eligibleDays}>
          <Input type="number" inputMode="numeric" min={0} max={31} step={1} value={form.eligibleDays} onChange={(e) => set({ eligibleDays: e.target.value })} />
        </Field>
        <Field label="Amount paid (₹)" required={settings.requireAmountPaid} error={errors.amountPaid} hint={remaining !== null && Number.isFinite(remaining) ? `Remaining: ${money(Math.round(remaining * 100))}` : undefined}>
          <Input type="number" inputMode="decimal" min={0} step="0.01" value={form.amountPaid} onChange={(e) => set({ amountPaid: e.target.value })} aria-invalid={!!errors.amountPaid} />
        </Field>
        <DateModeField
          label="Record date"
          value={form.recordDate}
          mode={form.dateMode}
          onChange={(nextDate) => set({ recordDate: nextDate })}
          onModeChange={(nextMode) => set({ dateMode: nextMode })}
          maxDate={todayIst()}
          hint={form.dateMode === "AUTO" ? "Automatic IST date (Asia/Kolkata)" : "Manual date selected"}
          error={errors.recordDate}
        />
        <Field label="Status" hint="Automatic: from the amount paid">
          <Select value={form.status} onChange={(e) => set({ status: e.target.value })}>
            <option value="AUTO">Automatic</option>
            {RECORD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {RECORD_STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </Field>
        <DynamicMasterSelect
          category="brand"
          label="Brand"
          value={form.brand}
          onChange={(nextBrand) => set({ brand: nextBrand })}
          locations={meta.locations}
          hint="Select an existing brand or click + Add New Brand"
        />
        {settings.customFields.map((c) => (
          <Field key={c.key} label={c.label} required={c.required} error={errors[`extraData.${c.key}`]}>
            <Input
              type={c.type === "number" ? "number" : "text"}
              value={form.extraData[c.key] ?? ""}
              onChange={(e) => set({ extraData: { ...form.extraData, [c.key]: e.target.value } })}
              maxLength={200}
            />
          </Field>
        ))}
      </div>
      <Field label="Remarks" error={errors.remarks}>
        <Textarea value={form.remarks} maxLength={500} onChange={(e) => set({ remarks: e.target.value })} />
      </Field>

      {conflictId ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          A record for this employee and month already exists.{" "}
          <a className="font-medium underline" href={`/dashboard/lunch-amount/records?open=${conflictId}`}>
            Open the existing record
          </a>{" "}
          to edit it.
        </p>
      ) : null}

      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" loading={saving}>
          {record ? "Save changes" : "Save lunch amount"}
        </Button>
      </div>
    </form>
  );
}
