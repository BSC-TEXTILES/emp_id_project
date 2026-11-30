"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/card";
import { formatDateTime } from "@bsc/backend/lib/format";
import { cn } from "@bsc/backend/lib/utils";

type NotificationRow = {
  id: number;
  type: string;
  title: string;
  message: string | null;
  link: string | null;
  isRead: boolean;
  createdAt: string;
};

export function NotificationList({ notifications, unreadCount }: { notifications: NotificationRow[]; unreadCount: number }) {
  const router = useRouter();
  const [rows, setRows] = useState(notifications);
  const [unread, setUnread] = useState(unreadCount);
  const [saving, setSaving] = useState(false);

  async function markAll() {
    setSaving(true);
    const res = await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify({ all: true }),
    }).catch(() => null);
    setSaving(false);
    if (!res || !res.ok) {
      toast.error("Could not update notifications");
      return;
    }
    setRows((prev) => prev.map((r) => ({ ...r, isRead: true })));
    setUnread(0);
    toast.success("All notifications marked as read");
    router.refresh();
  }

  async function markOne(id: number) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, isRead: true } : r)));
    setUnread((u) => Math.max(0, u - 1));
    await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify({ ids: [id] }),
    }).catch(() => undefined);
    router.refresh();
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Inbox</h2>
          <p className="text-xs text-slate-500">{unread} unread notification(s)</p>
        </div>
        <Button size="sm" variant="outline" onClick={markAll} loading={saving} disabled={unread === 0}>
          <CheckCheck className="h-4 w-4" /> Mark all as read
        </Button>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={<Bell className="h-10 w-10" />} title="No notifications yet" description="Registrations, document uploads and approvals will appear here." />
      ) : (
        <div className="divide-y divide-slate-100">
          {rows.map((row) => {
            const content = (
              <>
                <span
                  className={cn(
                    "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                    row.isRead ? "bg-slate-200" : "bg-brand-600",
                  )}
                />
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm", row.isRead ? "text-slate-600" : "font-medium text-slate-900")}>{row.title}</p>
                  {row.message ? <p className="mt-0.5 text-xs text-slate-500">{row.message}</p> : null}
                  <p className="mt-1 text-[11px] text-slate-400">{formatDateTime(row.createdAt)}</p>
                </div>
              </>
            );
            return (
              <div key={row.id} className={cn("flex items-start gap-3 px-5 py-3", !row.isRead && "bg-brand-50/40")}>
                {row.link ? (
                  <Link href={row.link} onClick={() => !row.isRead && markOne(row.id)} className="flex flex-1 gap-3">
                    {content}
                  </Link>
                ) : (
                  <div className="flex flex-1 gap-3">{content}</div>
                )}
                {!row.isRead ? (
                  <button onClick={() => markOne(row.id)} className="text-xs font-medium text-brand-700 hover:underline">
                    Mark read
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
