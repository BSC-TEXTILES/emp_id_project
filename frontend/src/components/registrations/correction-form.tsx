"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { auditedFetch } from "@/lib/audit-client";

type Editable = {
  fullName: string;
  fatherName: string;
  mobile: string;
  email: string;
  currentAddress: string;
  permanentAddress: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
};
const FIELDS: [keyof Editable, string][] = [
  ["fullName", "Full name"],
  ["fatherName", "Father / husband name"],
  ["mobile", "Mobile"],
  ["email", "Email"],
  ["emergencyContactName", "Emergency contact name"],
  ["emergencyContactPhone", "Emergency contact phone"],
  ["currentAddress", "Present address"],
  ["permanentAddress", "Permanent address"],
];

/**
 * Correct a registration HR sent back and return it to the HR queue. Only the
 * fields that changed are sent; the server records their before/after values.
 */
export function CorrectionForm({ detail, onDone }: { detail: Record<string, unknown> & { id: number }; onDone: () => void }) {
  const initial = Object.fromEntries(FIELDS.map(([k]) => [k, (detail[k] as string | null) ?? ""])) as Editable;
  const [values, setValues] = useState<Editable>(initial);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async () => {
    const changes = Object.fromEntries(
      Object.entries(values).filter(([k, v]) => v.trim() !== (initial[k as keyof Editable] ?? "").trim()).map(([k, v]) => [k, v.trim()]),
    );
    setBusy(true);
    setErrors({});
    try {
      const res = await auditedFetch(`/api/registrations/${detail.id}/resubmit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ changes, remarks: note.trim() || undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (body.fieldErrors) {
          setErrors(Object.fromEntries(Object.entries(body.fieldErrors as Record<string, string>).map(([k, v]) => [k.replace(/^changes\./, ""), v])));
        }
        throw new Error(body.error ?? "Could not resubmit");
      }
      toast.success(body.changed?.length ? `Resubmitted with ${body.changed.length} correction(s)` : "Resubmitted to HR");
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/60 p-4">
      <div>
        <h4 className="text-sm font-semibold text-amber-900">Update details &amp; resubmit</h4>
        <p className="text-xs text-amber-800">HR asked for corrections. Edit what is wrong, then resubmit; the changes are recorded with their previous values.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map(([k, label]) => (
          <Field key={k} label={label} error={errors[k]}>
            {k.endsWith("Address") ? (
              <Textarea className="min-h-[60px]" value={values[k]} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} />
            ) : (
              <Input value={values[k]} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} />
            )}
          </Field>
        ))}
      </div>
      <Field label="Note for HR" hint="Optional">
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      </Field>
      <div className="flex justify-end">
        <Button size="sm" onClick={submit} loading={busy}>
          <Send className="h-3.5 w-3.5" /> Resubmit to HR
        </Button>
      </div>
    </section>
  );
}
