"use client";

import { useEffect, useRef, useState } from "react";
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import { AlertTriangle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export type DeleteResponse = { ok?: boolean; message?: string; referenceId?: string; mode?: string; filesFailed?: number; error?: string };

/**
 * Standard confirmation for every permanent deletion.
 *
 * Shows the record type, name and unique ID with a permanent-deletion warning.
 * When `typedConfirmation` is set, the user must type that value (e.g. the
 * Employee ID) before Delete is enabled; it is also sent to the server, which
 * re-checks it. A ref guard blocks double clicks and repeated submissions.
 */
export function DeleteConfirmDialog({
  open,
  onOpenChange,
  recordType,
  recordName,
  recordId,
  endpoint,
  typedConfirmation,
  consequences,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recordType: string;
  recordName: string;
  recordId: string | number;
  /** API URL that receives the DELETE request. */
  endpoint: string;
  /** Value the user must type to enable Delete; sent as confirmEmployeeCode. */
  typedConfirmation?: string;
  /** Extra lines describing what will be removed. */
  consequences?: string[];
  onDeleted?: (data: DeleteResponse) => void;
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

  const matches = !typedConfirmation || typed.trim().toUpperCase() === typedConfirmation.trim().toUpperCase();

  async function confirm() {
    if (inFlight.current || !matches) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "DELETE",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: typedConfirmation ? JSON.stringify({ confirmEmployeeCode: typed.trim() }) : undefined,
      });
      const data: DeleteResponse = await res.json().catch(() => ({}));
      if (!res.ok) {
        const message =
          res.status === 403
            ? "You do not have permission to delete this record."
            : res.status === 404
              ? "This record no longer exists. It may already have been deleted."
              : res.status === 429
                ? data.error ?? "Too many delete requests. Please wait and try again."
                : data.error ?? "Could not delete the record. Please try again.";
        setError(message);
        toast.error(message);
        if (res.status === 404) onDeleted?.(data);
        return;
      }
      toast.success(data.message ?? `${recordType} deleted`, {
        description: [
          data.filesFailed ? `${data.filesFailed} stored file(s) could not be removed and were logged for review.` : null,
          data.referenceId ? `Reference ${data.referenceId}` : null,
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
      });
      onOpenChange(false);
      onDeleted?.(data);
    } catch {
      const message = "Network error. The record was not deleted.";
      setError(message);
      toast.error(message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="fixed inset-0 z-40 bg-overlay/45 backdrop-blur-[2px] data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out" />
        <AlertDialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100vw-1.5rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-5 shadow-overlay data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out sm:p-6">
          <AlertDialogPrimitive.Title className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <AlertTriangle className="h-5 w-5 text-rose-600" /> Delete {recordType.toLowerCase()}?
          </AlertDialogPrimitive.Title>
          <AlertDialogPrimitive.Description className="mt-2 text-sm text-slate-600">
            This permanently deletes the record. It cannot be undone.
          </AlertDialogPrimitive.Description>

          <dl className="mt-4 grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm">
            <dt className="text-rose-700">Type</dt>
            <dd className="font-medium text-rose-950">{recordType}</dd>
            <dt className="text-rose-700">Name</dt>
            <dd className="break-words font-medium text-rose-950">{recordName}</dd>
            <dt className="text-rose-700">ID</dt>
            <dd className="font-mono font-semibold text-rose-950">{recordId}</dd>
          </dl>

          {consequences?.length ? (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-slate-600">
              {consequences.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}

          {typedConfirmation ? (
            <label className="mt-4 block text-sm text-slate-700">
              Type <span className="font-mono font-semibold">{typedConfirmation}</span> to confirm
              <input
                autoFocus
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && matches && confirm()}
                disabled={busy}
                autoComplete="off"
                spellCheck={false}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900 uppercase focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-200"
                aria-label={`Type ${typedConfirmation} to confirm`}
              />
            </label>
          ) : null}

          {error ? <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p> : null}

          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" loading={busy} disabled={!matches || busy} onClick={confirm}>
              <Trash2 className="h-4 w-4" /> Confirm Delete
            </Button>
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
