"use client";

import { useState, useEffect } from "react";
import { Bell, CalendarDays, Clock, Save, Loader2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader } from "@/components/ui/card";
import { Label } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";

interface NotificationSettings {
  birthdayEnabled: boolean;
  upcomingEnabled: boolean;
  upcomingDays: number;
  reminderTime: string;
  notifyOwnLocationOnly: boolean;
  notifyFloorManagers: boolean;
}

export function NotificationSettings() {
  const [settings, setSettings] = useState<NotificationSettings>({
    birthdayEnabled: true,
    upcomingEnabled: true,
    upcomingDays: 7,
    reminderTime: "09:00",
    notifyOwnLocationOnly: true,
    notifyFloorManagers: true,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function fetchSettings() {
    try {
      const res = await fetch("/api/notifications/settings", {
        headers: { "x-requested-with": "bsc-hrms" },
      });
      if (!res.ok) throw new Error("Failed to fetch settings");
      const data = await res.json();
      if (data.settings) {
        setSettings(data.settings);
      }
    } catch (err) {
      console.error("Failed to load notification settings:", err);
    } finally {
      setLoading(false);
    }
  }

  async function saveSettings() {
    setSaving(true);
    setSaved(false);
    try {
      const res = await fetch("/api/notifications/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify(settings),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Failed to save settings");
      }
      setSaved(true);
      toast.success("Notification settings saved");
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    fetchSettings();
  }, []);

  if (loading) {
    return (
      <Card>
        <CardHeader title="Notification Settings" description="Loading..." />
        <div className="p-5 space-y-4 animate-pulse">
          <div className="h-10 bg-slate-200 rounded" />
          <div className="h-10 bg-slate-200 rounded" />
          <div className="h-10 bg-slate-200 rounded" />
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader
        title={
          <div className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-brand-600" />
            Notification Settings
          </div>
        }
        description="Configure how and when you receive birthday and upcoming birthday notifications."
      />
      <div className="p-5 space-y-6">
        {/* Birthday Notifications */}
        <div className="rounded-lg border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-rose-600" />
            <h3 className="font-semibold text-slate-900">Birthday Notifications</h3>
          </div>
          <div className="space-y-3 ml-7">
            <div className="flex items-center justify-between">
              <div>
                <Label className="font-medium text-slate-900">Receive Birthday Notifications</Label>
                <p className="text-xs text-slate-500">Get notified when employees have their birthday today.</p>
              </div>
              <Switch
                checked={settings.birthdayEnabled}
                onCheckedChange={(checked) => setSettings((prev) => ({ ...prev, birthdayEnabled: checked }))}
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <Label className="font-medium text-slate-900">Notify Floor Managers</Label>
                <p className="text-xs text-slate-500">Send birthday notifications to floor managers of the employee's location.</p>
              </div>
              <Switch
                checked={settings.notifyFloorManagers}
                onCheckedChange={(checked) => setSettings((prev) => ({ ...prev, notifyFloorManagers: checked }))}
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <Label className="font-medium text-slate-900">Own Location Only</Label>
                <p className="text-xs text-slate-500">Only receive notifications for employees in your assigned location.</p>
              </div>
              <Switch
                checked={settings.notifyOwnLocationOnly}
                onCheckedChange={(checked) => setSettings((prev) => ({ ...prev, notifyOwnLocationOnly: checked }))}
              />
            </div>
          </div>
        </div>

        {/* Upcoming Birthday Reminders */}
        <div className="rounded-lg border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-blue-600" />
            <h3 className="font-semibold text-slate-900">Upcoming Birthday Reminders</h3>
          </div>
          <div className="space-y-4 ml-7">
            <div className="flex items-center justify-between">
              <div>
                <Label className="font-medium text-slate-900">Enable Upcoming Reminders</Label>
                <p className="text-xs text-slate-500">Receive reminders for upcoming birthdays.</p>
              </div>
              <Switch
                checked={settings.upcomingEnabled}
                onCheckedChange={(checked) => setSettings((prev) => ({ ...prev, upcomingEnabled: checked }))}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="upcomingDays" className="block text-sm font-medium text-slate-700 mb-1">
                  Reminder Window (Days)
                </Label>
                <Input
                  id="upcomingDays"
                  type="number"
                  min="1"
                  max="90"
                  value={settings.upcomingDays}
                  onChange={(e) => setSettings((prev) => ({ ...prev, upcomingDays: parseInt(e.target.value) || 7 }))}
                  className="w-full"
                />
                <p className="mt-1 text-xs text-slate-500">How many days in advance to show upcoming birthdays.</p>
              </div>

              <div>
                <Label htmlFor="reminderTime" className="block text-sm font-medium text-slate-700 mb-1">
                  Reminder Time
                </Label>
                <Input
                  id="reminderTime"
                  type="time"
                  value={settings.reminderTime}
                  onChange={(e) => setSettings((prev) => ({ ...prev, reminderTime: e.target.value }))}
                  className="w-full"
                />
                <p className="mt-1 text-xs text-slate-500">Time of day to send upcoming birthday reminders.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Save Button */}
        <div className="flex justify-end pt-4 border-t border-slate-100">
          <Button
            onClick={saveSettings}
            loading={saving}
            className="gap-2"
          >
            <Save className="h-4 w-4" />
            {saved ? (
              <>
                <CheckCircle2 className="h-4 w-4" /> Saved
              </>
            ) : (
              "Save Settings"
            )}
          </Button>
        </div>
      </div>
    </Card>
  );
}