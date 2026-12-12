"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { auditedFetch } from "@/lib/audit-client";

/**
 * Records the print in the audit trail (server-side), then opens the browser's
 * print dialog. The server can only record that printing was started; whether
 * the printer produced the card is not observable.
 */
export function PrintButton({ employeeId }: { employeeId?: number }) {
  const [busy, setBusy] = useState(false);
  const print = async () => {
    if (employeeId) {
      setBusy(true);
      try {
        const res = await auditedFetch("/api/audit/lifecycle", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ employeeId, action: "PRINT" }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          toast.error(body.error ?? "Could not record the print in the audit trail");
        }
      } catch {
        toast.error("Could not record the print in the audit trail");
      } finally {
        setBusy(false);
      }
    }
    window.print();
  };
  return (
    <Button onClick={print} loading={busy} className="no-print">
      <Printer className="h-4 w-4" /> Print card
    </Button>
  );
}
