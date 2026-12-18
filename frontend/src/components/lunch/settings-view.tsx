"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@bsc/backend/lib/utils";
import type { CustomField, LunchSettings } from "@bsc/backend/lib/lunch/constants";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { ErrorBanner, PageHeader, Pagination, TableSkeleton, apiSend, buildQuery, dateTime, selectClass, useLunchData } from "./shared";

type Definition = { key: string; label: string; type: "money" | "integer" | "boolean" | "fields"; min?: number; max?: number };
type SettingsResponse = { settings: LunchSettings; definitions: Record<string, Definition> };

type AuditEntry = {
  id: number;
  recordId: number | null;
  importId: number | null;
  importCode: string | null;
  employeeCode: string | null;
  fullName: string | null;
  action: string;
  actorName: string | null;
  actorRole: string | null;
  changedFields: string[];
  reason: string | null;
  ip: string | null;
  createdAt: string;
};

const ACTIONS: Record<string, string> = {
  CREATED: "Record added",
  UPDATED: "Record edited",
  DELETED: "Record deleted",
  IMPORT_PREVIEWED: "Sheet uploaded",
  IMPORT_REMAPPED: "Import columns remapped",
  IMPORT_ROW_CORRECTED: "Import row corrected",
  IMPORT_COMMITTED: "Import confirmed",
  IMPORT_DISCARDED: "Import discarded",
  SETTINGS_UPDATED: "Settings changed",
};

function SettingsForm() {
  const { data, error, loading, reload, setData } = useLunchData<SettingsResponse>("/api/lunch/settings");
  const [form, setForm] = useState<LunchSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);

  useEffect(() => {
    if (data) setForm(data.settings);
  }, [data]);

  if (error) return <ErrorBanner message={error} onRetry={reload} />;
  if (loading || !data || !form) return <TableSkeleton rows={6} cols={2} />;

  const defs = Object.entries(data.definitions).filter(([, d]) => d.type !== "fields");
  const dirty = JSON.stringify(form) !== JSON.stringify(data.settings);
  const set = (k: keyof LunchSettings, v: unknown) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const setField = (i: number, patch: Partial<CustomField>) =>
    set(
      "customFields",
      form.customFields.map((c, j) => (j === i ? { ...c, ...patch } : c)),
    );

  async function save() {
    if (!form) return;
    const keys = form.customFields.map((c) => c.key);
    const bad = form.customFields.find((c) => !c.label.trim() || !/^[a-z][a-z0-9_]{1,29}$/.test(c.key));
    if (bad) {
      setFieldError(`Each additional field needs a label and a key of 2–30 lowercase letters, digits or underscores, starting with a letter${bad.label ? ` (check “${bad.label}”)` : ""}`);
      return;
    }
    if (new Set(keys).size !== keys.length) {
      setFieldError("Two additional fields use the same key");
      return;
    }
    setFieldError(null);
    setSaving(true);
    try {
      const res = await apiSend<{ settings: LunchSettings }>("/api/lunch/settings", "PUT", form);
      setData({ ...data!, settings: res.settings });
      toast.success("Lunch amount settings saved");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="card space-y-4 p-5">
        <h2 className="text-sm font-semibold text-slate-900">Validation rules</h2>
        <p className="text-sm text-slate-500">These rules apply to manual entries and Excel imports alike.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {defs
            .filter(([, d]) => d.type !== "boolean")
            .map(([field, d]) => (
              <Field key={field} label={d.label} required hint={`Between ${d.min?.toLocaleString("en-IN")} and ${d.max?.toLocaleString("en-IN")}`}>
                <Input
                  type="number"
                  min={d.min}
                  max={d.max}
                  step={d.type === "money" ? "0.01" : 1}
                  value={String(form[field as keyof LunchSettings] ?? "")}
                  onChange={(e) => set(field as keyof LunchSettings, e.target.value === "" ? "" : Number(e.target.value))}
                />
              </Field>
            ))}
        </div>
        <div className="space-y-2.5 pt-1">
          {defs
            .filter(([, d]) => d.type === "boolean")
            .map(([field, d]) => (
              <label key={field} className="flex items-center gap-2.5 text-sm text-slate-700">
                <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={Boolean(form[field as keyof LunchSettings])} onChange={(e) => set(field as keyof LunchSettings, e.target.checked)} />
                {d.label}
              </label>
            ))}
        </div>
      </div>

      <div className="card space-y-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Additional fields</h2>
            <p className="text-sm text-slate-500">Extra columns kept with each lunch record, shown in the table, the entry form, imports and exports.</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={form.customFields.length >= 10}
            onClick={() => set("customFields", [...form.customFields, { key: "", label: "", type: "text", required: false }])}
          >
            <Plus className="h-3.5 w-3.5" /> Add field
          </Button>
        </div>
        {form.customFields.length ? (
          <div className="space-y-3">
            {form.customFields.map((c, i) => {
              const saved = data.settings.customFields.some((s) => s.key === c.key && c.key);
              return (
                <div key={i} className="grid items-end gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[1fr_1fr_8rem_auto_auto]">
                  <Field label="Label" required>
                    <Input
                      value={c.label}
                      maxLength={60}
                      onChange={(e) => {
                        const label = e.target.value;
                        const auto = saved ? {} : { key: label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "f_$1").slice(0, 30) };
                        setField(i, { label, ...auto });
                      }}
                    />
                  </Field>
                  <Field label="Key" required hint={saved ? "Fixed once saved, so stored values stay linked" : "Used in imports and exports"}>
                    <Input value={c.key} maxLength={30} disabled={saved} onChange={(e) => setField(i, { key: e.target.value })} />
                  </Field>
                  <Field label="Type" required>
                    <Select value={c.type} onChange={(e) => setField(i, { type: e.target.value as CustomField["type"] })}>
                      <option value="text">Text</option>
                      <option value="number">Number</option>
                    </Select>
                  </Field>
                  <label className="flex h-10 items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={c.required} onChange={(e) => setField(i, { required: e.target.checked })} />
                    Required
                  </label>
                  <button
                    type="button"
                    onClick={() => set("customFields", form.customFields.filter((_, j) => j !== i))}
                    className="flex h-10 items-center justify-center rounded-md px-2 text-slate-400 hover:bg-red-50 hover:text-red-700"
                    title={saved ? "Removing the field hides it; values already saved stay in the record history" : "Remove"}
                    aria-label={`Remove ${c.label || "field"}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-slate-500">No additional fields are configured.</p>
        )}
        {fieldError ? <p className="field-error">{fieldError}</p> : null}
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={!dirty || saving} onClick={() => setForm(data.settings)}>
          Discard changes
        </Button>
        <Button onClick={save} loading={saving} disabled={!dirty}>
          Save settings
        </Button>
      </div>
    </div>
  );
}

function AuditTrail() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => setPage(1), [q, action]);
  const { data, error, loading, reload } = useLunchData<{ total: number; page: number; pageSize: number; entries: AuditEntry[] }>(`/api/lunch/audit${buildQuery({ page, pageSize: 50, action, q })}`);

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-2 px-4 py-3">
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search employee, ID, import code or user" aria-label="Search the audit trail" className={cn(selectClass, "w-full sm:w-80")} />
        <select aria-label="Action" className={selectClass} value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">All actions</option>
          {Object.entries(ACTIONS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      <div className="card overflow-hidden">
        {loading && !data ? (
          <TableSkeleton rows={8} cols={5} />
        ) : !data?.entries.length ? (
          <p className="px-6 py-14 text-center text-sm text-slate-500">No audit entries {q || action ? "match these filters" : "yet"}.</p>
        ) : (
          <div className={cn("overflow-x-auto", loading && "opacity-60")}>
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">When</th>
                  <th className="px-3 py-2.5 font-semibold">Action</th>
                  <th className="px-3 py-2.5 font-semibold">Subject</th>
                  <th className="px-3 py-2.5 font-semibold">Details</th>
                  <th className="px-3 py-2.5 font-semibold">By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.entries.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-700">{dateTime(e.createdAt)}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {e.importId && (e.action === "CREATED" || e.action === "UPDATED") ? `${ACTIONS[e.action]} by import` : (ACTIONS[e.action] ?? e.action)}
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {e.fullName ? (
                        <a href={e.recordId ? `/dashboard/lunch-amount/records?open=${e.recordId}` : undefined} className={e.recordId ? "hover:text-brand-700" : undefined}>
                          {e.fullName} <span className="text-xs text-slate-500">({e.employeeCode})</span>
                        </a>
                      ) : e.importCode ? (
                        <a href={`/dashboard/lunch-amount/import/history/${e.importId}`} className="hover:text-brand-700">
                          Import {e.importCode}
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="max-w-[22rem] px-3 py-2 text-xs text-slate-600">
                      {e.changedFields.length ? `Changed: ${e.changedFields.join(", ")}` : null}
                      {e.reason ? <span className="block">Reason: {e.reason}</span> : null}
                      {!e.changedFields.length && !e.reason ? "—" : null}
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {e.actorName ?? "System"}
                      <span className="block text-xs text-slate-500">
                        {e.actorRole?.replace(/_/g, " ").toLowerCase() ?? ""}
                        {e.ip ? ` · ${e.ip}` : ""}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > data.pageSize ? (
          <div className="border-t border-slate-100 px-3 py-2">
            <Pagination page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function SettingsView({ initialTab = "settings" }: { initialTab?: "settings" | "audit" }) {
  const [tab, setTab] = useState<"settings" | "audit">(initialTab);
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("tab");
    if (requested === "audit" || requested === "settings") setTab(requested);
    else if (initialTab === "audit") window.history.replaceState(null, "", `${window.location.pathname}?tab=audit`);
  }, [initialTab]);
  return (
    <div className="space-y-5">
      <PageHeader
        title={tab === "audit" ? "Lunch change history and audit trail" : "Lunch amount settings"}
        subtitle={
          tab === "audit"
            ? "Every lunch amount record change, import step, settings change and export, with who did it and when"
            : "Validation rules, additional fields and the full change history of the module"
        }
      />
      <div className="flex gap-1 border-b border-slate-200" role="tablist">
        {(
          [
            ["settings", "Settings"],
            ["audit", "Audit trail"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => {
              setTab(k);
              window.history.replaceState(null, "", `${window.location.pathname}${k === "audit" ? "?tab=audit" : ""}`);
            }}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", tab === k ? "border-brand-700 text-brand-800" : "border-transparent text-slate-500 hover:text-slate-800")}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "settings" ? <SettingsForm /> : <AuditTrail />}
    </div>
  );
}
