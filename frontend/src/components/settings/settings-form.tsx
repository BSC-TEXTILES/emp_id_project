"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Save, Building, ShieldCheck, MapPin, Landmark, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";

export function SettingsForm({
  initial,
}: {
  initial: {
    companyName: string;
    companyTagline: string;
    companyAddress: string;
    companyPhone: string;
    companyEmail: string;
    employeeIdPrefix: string;
    employeeIdPadding: number;
    defaultLocationCode?: string;
    locationCodeMap?: Record<string, string>;
    loanCategories?: string[];
    loanDocumentCategories?: string[];
    publicRegistrationLocked?: boolean;
    publicRegistrationLockMessage?: string;
    publicRegistrationDeadline?: string;
    publicRegistrationUpdatedAt?: string | null;
  };
}) {
  const router = useRouter();

  const [form, setForm] = useState({
    company_name: initial.companyName,
    company_tagline: initial.companyTagline,
    company_address: initial.companyAddress,
    company_phone: initial.companyPhone,
    company_email: initial.companyEmail,
    employee_id_prefix: initial.employeeIdPrefix,
    employee_id_padding: String(initial.employeeIdPadding),
    employee_id_default_location: initial.defaultLocationCode || "DVG",
    employee_id_location_map: JSON.stringify(
      initial.locationCodeMap || {
        davangere: "DVG",
        davanagere: "DVG",
        dvg: "DVG",
        shivamogga: "SHV",
        shimoga: "SHV",
        shv: "SHV",
        belagavi: "BLG",
        belgaum: "BLG",
        blg: "BLG",
      },
      null,
      2,
    ),
    loan_categories: (
      initial.loanCategories || [
        "PERSONAL",
        "EMERGENCY",
        "MEDICAL",
        "SALARY_ADVANCE",
        "FESTIVAL_ADVANCE",
        "EDUCATION",
        "HOME",
        "VEHICLE",
        "OTHER",
      ]
    ).join(", "),
    loan_document_categories: (
      initial.loanDocumentCategories || [
        "Application",
        "Agreement",
        "ID Proof",
        "Salary Slip",
        "Approval Letter",
        "Promissory Note",
        "Disbursement Receipt",
        "Repayment Receipt",
        "Other",
      ]
    ).join(", "),
    public_registration_locked: initial.publicRegistrationLocked ? "true" : "false",
    public_registration_lock_message:
      initial.publicRegistrationLockMessage || "Given time is over. Connect to the admin.",
    public_registration_deadline: initial.publicRegistrationDeadline || "",
  });

  const [saving, setSaving] = useState(false);

  async function toggleLockImmediate() {
    const nextLocked = form.public_registration_locked === "true" ? "false" : "true";
    setForm((prev) => ({ ...prev, public_registration_locked: nextLocked }));
    setSaving(true);
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify({
        public_registration_locked: nextLocked,
        public_registration_lock_message: form.public_registration_lock_message,
        public_registration_deadline: form.public_registration_deadline,
      }),
    }).catch(() => null);
    setSaving(false);
    if (!res || !res.ok) {
      toast.error("Could not update registration lock");
      return;
    }
    toast.success(nextLocked === "true" ? "Public Self-Registration Locked" : "Public Self-Registration Unlocked");
    router.refresh();
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();

    // Validate JSON map
    try {
      JSON.parse(form.employee_id_location_map);
    } catch {
      toast.error("Location Code Map must be valid JSON format");
      return;
    }

    setSaving(true);
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify(form),
    }).catch(() => null);

    const data = await res?.json().catch(() => ({}));
    setSaving(false);

    if (!res || !res.ok) {
      toast.error(data?.error ?? "Could not save settings");
      return;
    }

    toast.success("System & Module settings saved successfully");
    router.refresh();
  }

  // Dynamic preview for next Employee ID
  const prefix = form.employee_id_prefix || "BSC";
  const loc = form.employee_id_default_location || "DVG";
  const pad = Number(form.employee_id_padding) || 4;
  const seqPreview = String(1).padStart(pad, "0");
  const fullIdPreview = `${prefix}-${loc}-${seqPreview}`;

  return (
    <div className="space-y-6">
      <form onSubmit={save} className="space-y-6">
        {/* Section 1: Organisation & Branding */}
        <Card>
          <CardHeader
            title="Organisation Branding & Contact"
            description="Official company identity printed on double-sided ID cards, PDF dossiers, and receipts."
          />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Company Name" required>
              <Input
                value={form.company_name}
                onChange={(e) => setForm({ ...form, company_name: e.target.value })}
              />
            </Field>

            <Field label="Tagline / Values">
              <Input
                value={form.company_tagline}
                onChange={(e) => setForm({ ...form, company_tagline: e.target.value })}
              />
            </Field>

            <Field label="Head Office Address" className="sm:col-span-2">
              <Input
                value={form.company_address}
                onChange={(e) => setForm({ ...form, company_address: e.target.value })}
              />
            </Field>

            <Field label="Contact Phone">
              <Input
                value={form.company_phone}
                onChange={(e) => setForm({ ...form, company_phone: e.target.value })}
              />
            </Field>

            <Field label="Contact Email">
              <Input
                type="email"
                value={form.company_email}
                onChange={(e) => setForm({ ...form, company_email: e.target.value })}
              />
            </Field>
          </CardBody>
        </Card>

        {/* Section 2: Global Employee ID Generator Configuration */}
        <Card>
          <CardHeader
            title="Global Employee ID Generator Settings"
            description="Configures the standardized atomic BSC-LOCATION-SEQUENCE employee code generation."
          />
          <CardBody className="space-y-4">
            <div className="rounded-xl border border-brand-200 bg-brand-50/60 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-brand-900 uppercase tracking-wide">Live Format Preview</p>
                <p className="text-2xl font-mono font-bold text-brand-800 mt-1">{fullIdPreview}</p>
              </div>
              <div className="text-xs text-brand-700 max-w-sm">
                Generated with atomic row-locking on independent per-location counters (never decremented on deletion).
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Prefix" hint="Company prefix (e.g. BSC)">
                <Input
                  value={form.employee_id_prefix}
                  maxLength={10}
                  onChange={(e) =>
                    setForm({ ...form, employee_id_prefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })
                  }
                />
              </Field>

              <Field label="Default Location Code" hint="Fallback location code (e.g. DVG)">
                <Input
                  value={form.employee_id_default_location}
                  maxLength={6}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      employee_id_default_location: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""),
                    })
                  }
                />
              </Field>

              <Field label="Sequence Width / Padding" hint="Digit width (e.g. 4 gives 0001)">
                <Input
                  type="number"
                  min={1}
                  max={8}
                  value={form.employee_id_padding}
                  onChange={(e) => setForm({ ...form, employee_id_padding: e.target.value })}
                />
              </Field>
            </div>

            <div>
              <Field
                label="Location Code Map (JSON)"
                hint="Maps store/city names to standardized 3-letter uppercase sequence codes"
              >
                <textarea
                  rows={6}
                  value={form.employee_id_location_map}
                  onChange={(e) => setForm({ ...form, employee_id_location_map: e.target.value })}
                  className="block w-full rounded-md border border-slate-300 font-mono text-xs p-3 focus:border-brand-500 focus:ring-1 focus:ring-brand-500"
                />
              </Field>
            </div>
          </CardBody>
        </Card>

        {/* Section 3: Loan & Document Categories */}
        <Card>
          <CardHeader
            title="Loan & Document Module Categories"
            description="Manage configurable categories available for loan applications and attached verification documents."
          />
          <CardBody className="space-y-4">
            <Field
              label="Loan Categories (Comma-separated)"
              hint="Available when creating and categorizing employee loans"
            >
              <Input
                value={form.loan_categories}
                onChange={(e) => setForm({ ...form, loan_categories: e.target.value })}
              />
            </Field>

            <Field
              label="Loan Document Categories (Comma-separated)"
              hint="Available when attaching legal agreements and verification documents"
            >
              <Input
                value={form.loan_document_categories}
                onChange={(e) => setForm({ ...form, loan_document_categories: e.target.value })}
              />
            </Field>
          </CardBody>
        </Card>

        {/* Section 4: Public Employee Self-Registration Lock */}
        <Card>
          <CardHeader
            title="Public Employee Self-Registration Lock"
            description="Lock or unlock the public /register self-registration page and API at any time, or set a Last Date & Time for automatic locking. Internal HR registration (/dashboard/registrations/new) remains available."
          />
          <CardBody className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Status:{" "}
                  <span className={form.public_registration_locked === "true" ? "text-rose-700" : "text-emerald-700"}>
                    {form.public_registration_locked === "true" ? "Locked (Closed to Public)" : "Unlocked (Open for Registration)"}
                  </span>
                </p>
                <p className="text-xs text-slate-500">
                  When locked (manually or after Last Date &amp; Time), visitors opening /register see your lock message and cannot submit.
                </p>
                {initial.publicRegistrationUpdatedAt ? (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Last updated:{" "}
                    <span className="font-medium text-slate-700">
                      {new Date(initial.publicRegistrationUpdatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                    </span>
                  </p>
                ) : null}
              </div>
              <Button
                type="button"
                variant={form.public_registration_locked === "true" ? "outline" : "danger"}
                loading={saving}
                onClick={() => void toggleLockImmediate()}
              >
                {form.public_registration_locked === "true" ? "Unlock Self-Registration" : "Lock Self-Registration"}
              </Button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Last Date & Time (Auto-Lock Deadline, IST)"
                hint="Optional: registration automatically locks after this date and time"
              >
                <div className="flex items-center gap-2">
                  <Input
                    type="datetime-local"
                    value={form.public_registration_deadline}
                    onChange={(e) => setForm({ ...form, public_registration_deadline: e.target.value })}
                  />
                  {form.public_registration_deadline ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setForm({ ...form, public_registration_deadline: "" })}
                    >
                      Clear
                    </Button>
                  ) : null}
                </div>
              </Field>

              <Field
                label="Lock Message"
                hint="Shown to users when public self-registration is locked"
              >
                <Input
                  value={form.public_registration_lock_message}
                  onChange={(e) => setForm({ ...form, public_registration_lock_message: e.target.value })}
                />
              </Field>
            </div>
          </CardBody>
        </Card>

        <div className="flex justify-end pt-2">
          <Button type="submit" loading={saving} size="lg">
            <Save className="h-4 w-4" /> Save System Settings
          </Button>
        </div>
      </form>
    </div>
  );
}
