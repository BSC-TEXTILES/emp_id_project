"use client";

import { useEffect, useRef, useState } from "react";
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import { AlertTriangle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export type BulkDeleteItem = {
  id: number;
  label: string;
  sublabel?: string;
};

export type BulkDeleteResponse = {
  ok?: boolean;
  message?: string;
  referenceId?: string;
  deletedCount?: number;
  anonymizedCount?: number;
  skippedCount?: number;
  failedCount?: number;
  deleted?: Array<{ id: number; name?: string; employeeCode?: string }>;
  anonymized?: Array<{ id: number; employeeCode?: string }>;
  skipped?: Array<{ id: number; name?: string; reason: string }>;
  failed?: Array<{ id: number; employeeCode?: string; reason: string }>;
  error?: string;
};

/**
 * Shared confirmation modal for bulk permanent deletions across Employee Directory and Org Sections.
 */
export function BulkDeleteDialog({
  open,
  onOpenChange,
  title,
  description,
  items,
  endpoint,
  extraPayload,
  requireConfirmation = true,
  consequences,
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  items: BulkDeleteItem[];
  endpoint: string;
  extraPayload?: Record<string, unknown>;
  requireConfirmation?: boolean;
  consequences?: string[];
  onCompleted?: (data: BulkDeleteResponse) => void;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    if (open) {
      setTyped("");
      setError(null);
    }
  }, [open]);

  const matches = !requireConfirmation || typed.trim().toUpperCase() === "DELETE";

  async function confirm() {
    if (inFlight.current || !matches || items.length === 0) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({
          ...(extraPayload ?? {}),
          ids: items.map((item) => item.id),
          ...(requireConfirmation ? { confirmation: typed.trim().toUpperCase() } : {}),
        }),
      });
      const data: BulkDeleteResponse = await res.json().catch(() => ({}));
      if (!res.ok && res.status !== 409) {
        const message =
          res.status === 403
            ? "You do not have permission to perform bulk deletion."
            : res.status === 429
              ? data.error ?? "Too many delete requests. Please wait and try again."
              : data.error ?? "Bulk delete failed. Please try again.";
        setError(message);
        toast.error(message);
        return;
      }

      const issueCount = (data.failedCount ?? 0) + (data.skippedCount ?? 0);
      if (data.ok) {
        if (issueCount > 0) {
          toast.warning(data.message ?? "Bulk delete completed with some skipped items", {
            description: data.referenceId ? `Reference ${data.referenceId}` : undefined,
          });
        } else {
          toast.success(data.message ?? "Selected records deleted", {
            description: data.referenceId ? `Reference ${data.referenceId}` : undefined,
          });
        }
        onOpenChange(false);
        onCompleted?.(data);
      } else {
        const firstReason = data.skipped?.[0]?.reason ?? data.failed?.[0]?.reason ?? data.message ?? "No selected records could be deleted.";
        setError(firstReason);
        toast.error(firstReason);
        onCompleted?.(data);
      }
    } catch {
      const message = "Network error during bulk deletion.";
      setError(message);
      toast.error(message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const previewItems = items.slice(0, 8);
  const remainingCount = Math.max(0, items.length - previewItems.length);

  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="fixed inset-0 z-40 bg-overlay/45 backdrop-blur-[2px] data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out" />
        <AlertDialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100vw-1.5rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-5 shadow-overlay data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out sm:p-6">
          <AlertDialogPrimitive.Title className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <AlertTriangle className="h-5 w-5 text-rose-600" /> {title}
          </AlertDialogPrimitive.Title>
          <AlertDialogPrimitive.Description className="mt-2 text-sm text-slate-600">
            {description}
          </AlertDialogPrimitive.Description>

          <div className="mt-4 max-h-44 overflow-y-auto rounded-lg border border-rose-200 bg-rose-50 p-3">
            <ul className="space-y-1 text-xs text-rose-950">
              {previewItems.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{item.label}</span>
                  {item.sublabel ? <span className="shrink-0 font-mono text-rose-800">{item.sublabel}</span> : null}
                </li>
              ))}
              {remainingCount > 0 ? (
                <li className="pt-1 font-medium text-rose-700">+ {remainingCount} more selected item(s)</li>
              ) : null}
            </ul>
          </div>

          {consequences?.length ? (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-slate-600">
              {consequences.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}

          {requireConfirmation ? (
            <label className="mt-4 block text-sm text-slate-700">
              Type <span className="font-mono font-semibold">DELETE</span> to confirm
              <input
                autoFocus
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && matches && confirm()}
                disabled={busy}
                autoComplete="off"
                spellCheck={false}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono uppercase text-slate-900 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-200"
                aria-label="Type DELETE to confirm"
              />
            </label>
          ) : null}

          {error ? (
            <p role="alert" className="mt-3 text-sm text-rose-700">
              {error}
            </p>
          ) : null}

          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={confirm}
              loading={busy}
              disabled={!matches || items.length === 0}
            >
              <Trash2 className="h-4 w-4" /> Delete ({items.length})
            </Button>
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
