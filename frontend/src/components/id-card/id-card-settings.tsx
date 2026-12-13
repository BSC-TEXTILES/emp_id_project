"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ExternalLink, MapPin, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, EmptyState } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";

type FieldErrors = Record<string, string>;

async function send<T = unknown>(url: string, method: string, body?: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string; fieldErrors: FieldErrors }> {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json", "x-requested-with": "bsc-hrms" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  if (!res) return { ok: false, error: "Network error — please try again", fieldErrors: {} };
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: data?.error ?? "Request failed", fieldErrors: data?.fieldErrors ?? {} };
  return { ok: true, data: data as T };
}

/* ---------------------------------------------------------------------------------------------- */
/* ID card text + public profile visibility                                                        */
/* ---------------------------------------------------------------------------------------------- */

export type IdCardSettingsValue = {
  legalName: string;
  website: string;
  returnMode: "company" | "store";
  returnAddress: string;
  returnPhone: string;
  profileFields: Record<string, boolean>;
  instagramUrl: string;
  facebookUrl: string;
  employeeLoginUrl: string;
  showInstagramIcon: boolean;
  showFacebookIcon: boolean;
  showEmployeeLoginIcon: boolean;
};

export function IdCardSettingsForm({
  initial,
  fields,
  sampleEmployee,
}: {
  initial: IdCardSettingsValue;
  fields: { key: string; label: string }[];
  sampleEmployee?: { id: number; employeeCode: string; fullName: string; qrToken: string | null } | null;
}) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof IdCardSettingsValue>(key: K, value: IdCardSettingsValue[K]) => setForm((f) => ({ ...f, [key]: value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const result = await send("/api/settings/id-card", "PATCH", form);
    setSaving(false);
    if (!result.ok) {
      setErrors(result.fieldErrors);
      toast.error(result.error);
      return;
    }
    setErrors({});
    toast.success("ID card and profile settings saved");
  }

  return (
    <Card>
      <CardHeader title="ID card back side & public profile" description="Text printed on the back of every card, and the details shown when a card's QR code is scanned." />
      <CardBody>
        <form onSubmit={save} className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Company name on the card" required htmlFor="ic-legal" error={errors.legalName}>
              <Input id="ic-legal" value={form.legalName} onChange={(e) => set("legalName", e.target.value)} maxLength={80} />
            </Field>
            <Field label="Official website" htmlFor="ic-web" error={errors.website} hint="Printed on the card and linked from the profile.">
              <Input id="ic-web" value={form.website} onChange={(e) => set("website", e.target.value)} placeholder="www.houseofbsc.com" />
            </Field>
            <Field label="Return address shown on the card" required htmlFor="ic-mode" error={errors.returnMode}>
              <Select id="ic-mode" value={form.returnMode} onChange={(e) => set("returnMode", e.target.value as "company" | "store")}>
                <option value="company">Company address (same on every card)</option>
                <option value="store">Employee&apos;s assigned store</option>
              </Select>
            </Field>
            <Field label="Return phone" htmlFor="ic-phone" error={errors.returnPhone}>
              <Input id="ic-phone" value={form.returnPhone} onChange={(e) => set("returnPhone", e.target.value)} placeholder="+91 90715 55508" />
            </Field>
            <Field
              label="Company return address"
              htmlFor="ic-addr"
              className="md:col-span-2"
              error={errors.returnAddress}
              hint={form.returnMode === "store" ? "Used only for employees without an assigned store." : "At most 3 lines."}
            >
              <Textarea id="ic-addr" rows={3} value={form.returnAddress} onChange={(e) => set("returnAddress", e.target.value)} />
            </Field>
          </div>

          <fieldset className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-4">
            <div>
              <legend className="field-label">ID Card &amp; QR Landing Page — Social &amp; Employee Login Icons</legend>
              <p className="field-hint">
                Configure the clickable Instagram, Facebook, and Employee ID Card Login icons printed on the ID card back and shown on the QR landing page. Scanning a QR code displays only branding and these icons; employee records stay hidden until login.
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                <label className="flex cursor-pointer items-center justify-between text-xs font-semibold text-slate-800">
                  <span>Enable Instagram Icon</span>
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300"
                    checked={form.showInstagramIcon}
                    onChange={(e) => set("showInstagramIcon", e.target.checked)}
                  />
                </label>
                <Field label="Instagram profile URL" htmlFor="ic-ig" error={errors.instagramUrl}>
                  <Input
                    id="ic-ig"
                    type="url"
                    value={form.instagramUrl}
                    onChange={(e) => set("instagramUrl", e.target.value)}
                    placeholder="https://www.instagram.com/bsc.since1938/"
                  />
                </Field>
              </div>

              <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                <label className="flex cursor-pointer items-center justify-between text-xs font-semibold text-slate-800">
                  <span>Enable Facebook Icon</span>
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300"
                    checked={form.showFacebookIcon}
                    onChange={(e) => set("showFacebookIcon", e.target.checked)}
                  />
                </label>
                <Field label="Facebook page URL" htmlFor="ic-fb" error={errors.facebookUrl}>
                  <Input
                    id="ic-fb"
                    type="url"
                    value={form.facebookUrl}
                    onChange={(e) => set("facebookUrl", e.target.value)}
                    placeholder="https://www.facebook.com/BSC.Since1938/"
                  />
                </Field>
              </div>

              <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                <label className="flex cursor-pointer items-center justify-between text-xs font-semibold text-slate-800">
                  <span>Enable Employee Login Icon</span>
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300"
                    checked={form.showEmployeeLoginIcon}
                    onChange={(e) => set("showEmployeeLoginIcon", e.target.checked)}
                  />
                </label>
                <Field label="Employee login URL" htmlFor="ic-login" error={errors.employeeLoginUrl}>
                  <Input
                    id="ic-login"
                    value={form.employeeLoginUrl}
                    onChange={(e) => set("employeeLoginUrl", e.target.value)}
                    placeholder="https://empidcard.bsctextiles.in/login?source=id_card"
                  />
                </Field>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-slate-800">Live Card &amp; QR Icon Bar Preview</p>
                <p className="text-[11px] text-slate-500">Click any icon to test its destination.</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {form.showInstagramIcon && form.instagramUrl ? (
                  <a href={form.instagramUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-pink-200 bg-pink-50 px-3 py-1.5 text-xs font-semibold text-pink-700 hover:bg-pink-100">
                    Instagram <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {form.showFacebookIcon && form.facebookUrl ? (
                  <a href={form.facebookUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100">
                    Facebook <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {form.showEmployeeLoginIcon && form.employeeLoginUrl ? (
                  <a href={form.employeeLoginUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-200">
                    Employee Login <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {sampleEmployee ? (
                  <div className="flex items-center gap-2 border-l border-slate-200 pl-3">
                    <a
                      href={`/dashboard/employees/${sampleEmployee.id}/card`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-brand-700 hover:underline inline-flex items-center gap-1"
                    >
                      QR / Card Preview ({sampleEmployee.employeeCode}) <ExternalLink className="h-3 w-3" />
                    </a>
                    {sampleEmployee.qrToken ? (
                      <a
                        href={`/employee/profile/${encodeURIComponent(sampleEmployee.qrToken)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-semibold text-emerald-700 hover:underline inline-flex items-center gap-1"
                      >
                        Digital Profile Preview <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </fieldset>

          <fieldset>
            <legend className="field-label">Authorized Digital Profile Visibility</legend>
            <p className="field-hint mb-3">
              Public QR scans never display personal employee details. These toggles control what authorized users see after logging in; salary, bank, identity documents, and HR records remain protected.
            </p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {fields.map((f) => (
                <label key={f.key} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300"
                    checked={!!form.profileFields[f.key]}
                    onChange={(e) => set("profileFields", { ...form.profileFields, [f.key]: e.target.checked })}
                  />
                  {f.label}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex justify-end">
            <Button type="submit" loading={saving}>
              <Save className="h-4 w-4" /> Save settings
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

/* ---------------------------------------------------------------------------------------------- */
/* Social media & official accounts                                                                */
/* ---------------------------------------------------------------------------------------------- */

export type SocialLinkValue = { id: number; platform: string; label: string; handle: string | null; url: string; isActive: boolean; sortOrder: number };
type SocialDraft = { platform: string; label: string; handle: string; url: string; isActive: boolean; sortOrder: string };

const emptyDraft = (sortOrder: number): SocialDraft => ({ platform: "instagram", label: "", handle: "", url: "", isActive: true, sortOrder: String(sortOrder) });

export function SocialLinksManager({ initial, platforms }: { initial: SocialLinkValue[]; platforms: Record<string, { label: string; hosts: string[] }> }) {
  const [links, setLinks] = useState(initial);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [draft, setDraft] = useState<SocialDraft>(emptyDraft(0));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<SocialLinkValue | null>(null);

  function startEdit(link: SocialLinkValue | null) {
    setErrors({});
    if (link) {
      setEditing(link.id);
      setDraft({ platform: link.platform, label: link.label, handle: link.handle ?? "", url: link.url, isActive: link.isActive, sortOrder: String(link.sortOrder) });
    } else {
      setEditing("new");
      setDraft(emptyDraft((links.at(-1)?.sortOrder ?? 0) + 10));
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const body = { ...draft, sortOrder: Number(draft.sortOrder) || 0, handle: draft.handle || null };
    const result = editing === "new" ? await send("/api/settings/social-links", "POST", body) : await send(`/api/settings/social-links/${editing}`, "PATCH", body);
    setSaving(false);
    if (!result.ok) {
      setErrors(result.fieldErrors);
      toast.error(result.error);
      return;
    }
    const refreshed = await send<{ links: SocialLinkValue[] }>("/api/settings/social-links", "GET");
    if (refreshed.ok) setLinks(refreshed.data.links);
    setEditing(null);
    toast.success("Account saved");
  }

  async function remove(link: SocialLinkValue) {
    const result = await send(`/api/settings/social-links/${link.id}`, "DELETE");
    if (!result.ok) return toast.error(result.error);
    setLinks((l) => l.filter((x) => x.id !== link.id));
    toast.success(`${link.label} removed`);
  }

  const platformHosts = platforms[draft.platform]?.hosts ?? [];

  return (
    <Card>
      <CardHeader
        title="Social media & official accounts"
        description="Only accounts marked as shown appear on the public QR profile."
        action={
          editing === null ? (
            <Button size="sm" onClick={() => startEdit(null)}>
              <Plus className="h-3.5 w-3.5" /> Add account
            </Button>
          ) : null
        }
      />
      <CardBody className="space-y-3">
        {editing !== null ? (
          <form onSubmit={save} className="space-y-3 rounded-xl border border-brand-200 bg-brand-50/40 p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Platform" required htmlFor="sl-platform" error={errors.platform}>
                <Select id="sl-platform" value={draft.platform} onChange={(e) => setDraft({ ...draft, platform: e.target.value })}>
                  {Object.entries(platforms).map(([key, p]) => (
                    <option key={key} value={key}>
                      {p.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Display name" htmlFor="sl-label" error={errors.label} hint={`Defaults to "${platforms[draft.platform]?.label ?? ""}"`}>
                <Input id="sl-label" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} maxLength={80} />
              </Field>
              <Field label="Handle / username" htmlFor="sl-handle" error={errors.handle}>
                <Input id="sl-handle" value={draft.handle} onChange={(e) => setDraft({ ...draft, handle: e.target.value })} placeholder="@houseofbsc" maxLength={120} />
              </Field>
              <Field
                label="Link"
                required
                htmlFor="sl-url"
                error={errors.url}
                hint={platformHosts.length ? `Must be an https:// link on ${platformHosts.join(" or ")}` : "Must be an https:// link"}
              >
                <Input id="sl-url" type="url" value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} placeholder="https://" />
              </Field>
              <Field label="Display order" htmlFor="sl-order" error={errors.sortOrder}>
                <Input id="sl-order" type="number" min={0} max={999} value={draft.sortOrder} onChange={(e) => setDraft({ ...draft, sortOrder: e.target.value })} />
              </Field>
              <label className="flex items-center gap-2.5 self-end pb-2 text-sm">
                <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={draft.isActive} onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })} />
                Show on the public profile (approved)
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                <X className="h-4 w-4" /> Cancel
              </Button>
              <Button type="submit" loading={saving}>
                <Save className="h-4 w-4" /> Save account
              </Button>
            </div>
          </form>
        ) : null}

        {links.length === 0 && editing === null ? (
          <EmptyState title="No accounts yet" description="Add the company's Instagram, Facebook, YouTube or other official pages." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {links.map((link) => (
              <li key={link.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900">
                    {link.label}{" "}
                    <span className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${link.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                      {link.isActive ? "Shown" : "Hidden"}
                    </span>
                  </p>
                  <a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 truncate text-xs text-brand-700 hover:underline">
                    {link.handle ? `${link.handle} · ` : ""}
                    {link.url} <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                </div>
                <Button size="sm" variant="outline" onClick={() => startEdit(link)} aria-label={`Edit ${link.label}`}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button size="sm" variant="outline" onClick={() => setDeleting(link)} aria-label={`Delete ${link.label}`}>
                  <Trash2 className="h-3.5 w-3.5 text-red-600" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Remove this account?"
        description={deleting ? `${deleting.label} will no longer appear on employee profiles.` : ""}
        confirmLabel="Remove"
        onConfirm={() => {
          const target = deleting;
          setDeleting(null);
          if (target) void remove(target);
        }}
      />
    </Card>
  );
}

/* ---------------------------------------------------------------------------------------------- */
/* Store addresses & map links                                                                     */
/* ---------------------------------------------------------------------------------------------- */

export type StoreValue = {
  id: number;
  code: string;
  name: string;
  address: string | null;
  pincode: string | null;
  phone: string | null;
  mapUrl: string | null;
  latitude: number | string | null;
  longitude: number | string | null;
  isActive: boolean;
  fullAddress: string;
  directionsUrl: string;
};

type StoreDraft = { address: string; pincode: string; phone: string; mapUrl: string; latitude: string; longitude: string };

export function StoreSettingsManager({ initial }: { initial: StoreValue[] }) {
  const [stores, setStores] = useState(initial);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState<StoreDraft | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);

  function startEdit(s: StoreValue) {
    setErrors({});
    setEditing(s.id);
    setDraft({
      address: s.address ?? "",
      pincode: s.pincode ?? "",
      phone: s.phone ?? "",
      mapUrl: s.mapUrl ?? "",
      latitude: s.latitude === null ? "" : String(s.latitude),
      longitude: s.longitude === null ? "" : String(s.longitude),
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || editing === null) return;
    setSaving(true);
    const result = await send<{ store: StoreValue }>("/api/settings/stores", "PATCH", { id: editing, ...draft });
    setSaving(false);
    if (!result.ok) {
      setErrors(result.fieldErrors);
      toast.error(result.error);
      return;
    }
    setStores((list) => list.map((s) => (s.id === editing ? result.data.store : s)));
    setEditing(null);
    toast.success("Store details saved");
  }

  return (
    <Card>
      <CardHeader title="Store addresses & directions" description="Address, PIN code, phone and map link for each showroom. The QR profile's Get Directions button uses the employee's assigned store." />
      <CardBody>
        {stores.length === 0 ? (
          <EmptyState title="No locations" description="Add locations in System Settings first." />
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {stores.map((s) => (
              <li key={s.id} className="rounded-xl border border-slate-200 p-4">
                <div className="mb-2 flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {s.name} <span className="font-mono text-xs text-slate-500">{s.code}</span>
                      {!s.isActive ? <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">Inactive</span> : null}
                    </p>
                  </div>
                  {editing !== s.id ? (
                    <Button size="sm" variant="outline" onClick={() => startEdit(s)}>
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </Button>
                  ) : null}
                </div>

                {editing === s.id && draft ? (
                  <form onSubmit={save} className="space-y-3">
                    <Field label="Address" htmlFor={`st-addr-${s.id}`} error={errors.address}>
                      <Textarea id={`st-addr-${s.id}`} rows={2} value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} maxLength={255} />
                    </Field>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="PIN code" htmlFor={`st-pin-${s.id}`} error={errors.pincode}>
                        <Input id={`st-pin-${s.id}`} inputMode="numeric" maxLength={6} value={draft.pincode} onChange={(e) => setDraft({ ...draft, pincode: e.target.value.replace(/\D/g, "") })} />
                      </Field>
                      <Field label="Store phone" htmlFor={`st-phone-${s.id}`} error={errors.phone}>
                        <Input id={`st-phone-${s.id}`} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} maxLength={20} />
                      </Field>
                    </div>
                    <Field label="Map link" htmlFor={`st-map-${s.id}`} error={errors.mapUrl} hint="Paste the store's Google Maps share link. Leave empty to search by address.">
                      <Input id={`st-map-${s.id}`} type="url" value={draft.mapUrl} onChange={(e) => setDraft({ ...draft, mapUrl: e.target.value })} placeholder="https://maps.app.goo.gl/…" />
                    </Field>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Latitude" htmlFor={`st-lat-${s.id}`} error={errors.latitude}>
                        <Input id={`st-lat-${s.id}`} inputMode="decimal" value={draft.latitude} onChange={(e) => setDraft({ ...draft, latitude: e.target.value })} />
                      </Field>
                      <Field label="Longitude" htmlFor={`st-lng-${s.id}`} error={errors.longitude}>
                        <Input id={`st-lng-${s.id}`} inputMode="decimal" value={draft.longitude} onChange={(e) => setDraft({ ...draft, longitude: e.target.value })} />
                      </Field>
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                        Cancel
                      </Button>
                      <Button type="submit" loading={saving}>
                        <Save className="h-4 w-4" /> Save
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-1.5 text-sm text-slate-700">
                    <p className="whitespace-pre-line">{s.fullAddress || <span className="text-amber-700">No address entered</span>}</p>
                    {!s.pincode ? <p className="text-xs text-amber-700">PIN code missing</p> : null}
                    <p className="text-slate-500">{s.phone || "No phone entered"}</p>
                    {s.directionsUrl ? (
                      <a href={s.directionsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">
                        <MapPin className="h-3.5 w-3.5" /> Test Get Directions
                        {!s.mapUrl ? <span className="font-normal text-slate-500">(address search)</span> : null}
                      </a>
                    ) : null}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
