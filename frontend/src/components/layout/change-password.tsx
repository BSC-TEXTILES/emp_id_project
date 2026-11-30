"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export function ChangePasswordDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrors({});
    const res = await fetch("/api/auth/change-password", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify(form),
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setLoading(false);
    if (!res || !res.ok) {
      setErrors(data?.fieldErrors ?? {});
      toast.error(data?.error ?? "Could not change the password");
      return;
    }
    toast.success("Password updated successfully");
    setForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Change password" description="Use at least 10 characters with upper, lower case and a number.">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Current password" required error={errors.currentPassword}>
            <Input
              type="password"
              value={form.currentPassword}
              onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
              autoComplete="current-password"
              required
            />
          </Field>
          <Field label="New password" required error={errors.newPassword}>
            <Input
              type="password"
              value={form.newPassword}
              onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
              autoComplete="new-password"
              required
            />
          </Field>
          <Field label="Confirm new password" required error={errors.confirmPassword}>
            <Input
              type="password"
              value={form.confirmPassword}
              onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
              autoComplete="new-password"
              required
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={loading}>
              Update password
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
