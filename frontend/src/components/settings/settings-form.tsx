"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Save } from "lucide-react";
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
  });
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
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
    toast.success("System settings saved");
    router.refresh();
  }

  const preview = `${form.employee_id_prefix || "BSC"}${String(1).padStart(Number(form.employee_id_padding) || 4, "0")}`;

  return (
    <Card>
      <CardHeader title="Organisation & employee ID settings" description="Branding used across the app, PDFs and QR identity cards." />
      <CardBody>
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
          <Field label="Company name" required>
            <Input value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} />
          </Field>
          <Field label="Tagline">
            <Input value={form.company_tagline} onChange={(e) => setForm({ ...form, company_tagline: e.target.value })} />
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <Input value={form.company_address} onChange={(e) => setForm({ ...form, company_address: e.target.value })} />
          </Field>
          <Field label="Phone">
            <Input value={form.company_phone} onChange={(e) => setForm({ ...form, company_phone: e.target.value })} />
          </Field>
          <Field label="Email">
            <Input type="email" value={form.company_email} onChange={(e) => setForm({ ...form, company_email: e.target.value })} />
          </Field>
          <Field label="Employee ID prefix" hint={`Next generated ID looks like ${preview}`}>
            <Input value={form.employee_id_prefix} onChange={(e) => setForm({ ...form, employee_id_prefix: e.target.value.toUpperCase() })} maxLength={10} />
          </Field>
          <Field label="Employee ID number padding" hint="Number of digits, e.g. 4 gives BSC0001.">
            <Input type="number" min={1} max={8} value={form.employee_id_padding} onChange={(e) => setForm({ ...form, employee_id_padding: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" loading={saving}>
              <Save className="h-4 w-4" /> Save settings
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
