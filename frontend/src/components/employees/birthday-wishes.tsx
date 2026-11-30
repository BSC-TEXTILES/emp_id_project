"use client";

import { useState, useEffect } from "react";
import { Gift, Send, MessageSquare, X, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";

interface BirthdayWish {
  id: number;
  employeeId: number;
  senderId: number;
  senderName: string;
  message: string;
  isPredefined: boolean;
  createdAt: string;
}

interface BirthdayWishesProps {
  employeeId: number;
  employeeName: string;
  canSend?: boolean;
}

const PREDEFINED_WISHES = [
  "Happy Birthday! Wishing you a wonderful day filled with joy and happiness!",
  "Many happy returns of the day! May this year bring you success and prosperity!",
  "Happy Birthday! Hope your special day is as amazing as you are!",
  "Wishing you a fantastic birthday! Enjoy your day to the fullest!",
  "Happy Birthday! Here's to another year of great achievements!",
];

export function BirthdayWishes({ employeeId, employeeName, canSend = true }: BirthdayWishesProps) {
  const [wishes, setWishes] = useState<BirthdayWish[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [customMessage, setCustomMessage] = useState("");
  const [showCustom, setShowCustom] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function fetchWishes() {
    try {
      const res = await fetch(`/api/birthdays/wishes?employeeId=${employeeId}`, {
        headers: { "x-requested-with": "bsc-hrms" },
      });
      if (!res.ok) throw new Error("Failed to fetch wishes");
      const data = await res.json();
      setWishes(data.wishes ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load wishes");
    } finally {
      setLoading(false);
    }
  }

  async function sendWish(message: string, isPredefined: boolean) {
    if (sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/birthdays/wishes", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({ employeeId, message, isPredefined }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Failed to send wish");
      }
      setCustomMessage("");
      setShowCustom(false);
      fetchWishes();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send wish");
    } finally {
      setSending(false);
    }
  }

  useEffect(() => {
    fetchWishes();
  }, [employeeId]);

  if (loading) {
    return (
      <Card className="p-4">
        <div className="animate-pulse space-y-3">
          <div className="h-4 w-1/4 bg-slate-200 rounded" />
          <div className="h-20 bg-slate-200 rounded" />
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Gift className="h-5 w-5 text-rose-600" />
          <h3 className="font-semibold text-slate-900">Birthday Wishes</h3>
        </div>
        {canSend && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowCustom(true)}
            className="gap-1.5"
          >
            <MessageSquare className="h-3.5 w-3.5" /> Write a Wish
          </Button>
        )}
      </div>

      {showCustom && (
        <div className="mb-4 space-y-2">
          <label className="block text-sm font-medium text-slate-700">Your Message</label>
          <textarea
            value={customMessage}
            onChange={(e) => setCustomMessage(e.target.value)}
            placeholder="Write a personalized birthday message..."
            className="w-full min-h-[80px] p-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-brand-500 text-sm"
            rows={3}
          />
          <div className="flex gap-2">
            <Button size="sm" onClick={() => sendWish(customMessage, false)} loading={sending}>
              <Send className="h-3.5 w-3.5" /> Send
            </Button>
            <Button size="sm" variant="outline" onClick={() => setShowCustom(false)}>
              <X className="h-3.5 w-3.5" /> Cancel
            </Button>
          </div>
        </div>
      )}

      {canSend && !showCustom && (
        <div className="mb-4">
          <label className="block text-sm font-medium text-slate-700 mb-2">Quick Wishes</label>
          <div className="flex flex-wrap gap-2">
            {PREDEFINED_WISHES.map((wish, index) => (
              <Button
                key={index}
                size="sm"
                variant="outline"
                onClick={() => sendWish(wish, true)}
                loading={sending}
                className="whitespace-normal text-left h-auto px-3 py-2"
              >
                {wish}
              </Button>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      )}

      <div className="space-y-3 max-h-96 overflow-y-auto">
        {wishes.length > 0 ? (
          wishes.map((wish) => (
            <div
              key={wish.id}
              className={cn(
                "p-3 rounded-lg border",
                wish.isPredefined ? "bg-rose-50 border-rose-100" : "bg-slate-50 border-slate-100"
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-medium text-slate-900">{wish.senderName}</span>
                    {wish.isPredefined && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-rose-100 text-rose-700">
                        <Gift className="h-2.5 w-2.5" /> Predefined
                      </span>
                    )}
                    <span className="text-slate-400">{formatDateTime(wish.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-slate-700 text-sm">{wish.message}</p>
                </div>
              </div>
            </div>
          ))
        ) : (
          <div className="text-center py-8 text-slate-500">
            <Gift className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-2">No birthday wishes yet</p>
            {canSend && <p className="text-xs">Be the first to send a wish!</p>}
          </div>
        )}
      </div>
    </Card>
  );
}