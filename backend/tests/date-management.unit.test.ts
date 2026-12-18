import { describe, expect, it } from "vitest";
import {
  BUSINESS_TIMEZONE,
  DATE_PRESETS,
  formatDisplayDate,
  formatDisplayDateTime,
  isValidIsoDate,
  nowIstSnapshot,
  resolveDatePresetRange,
  todayIst,
} from "../lib/date";

describe("centralized IST date management", () => {
  it("uses Asia/Kolkata as the default business timezone", () => {
    expect(BUSINESS_TIMEZONE).toBe("Asia/Kolkata");
    // 2026-12-18T19:00:00Z is already 2026-12-19 00:30:00 in Asia/Kolkata
    const utcEvening = new Date("2026-12-18T19:00:00Z");
    expect(todayIst(utcEvening)).toBe("2026-12-19");
    const snap = nowIstSnapshot(utcEvening);
    expect(snap.displayDate).toBe("19-12-2026");
    expect(snap.displayDateTime).toBe("19-12-2026 00:30:00");
  });

  it("formats dates in DD-MM-YYYY and DD-MM-YYYY HH:MM:SS", () => {
    expect(formatDisplayDate("2026-12-18")).toBe("18-12-2026");
    expect(formatDisplayDateTime("2026-12-18T05:30:00Z")).toBe("18-12-2026 11:00:00");
  });

  it("strictly validates calendar dates and rejects impossible dates", () => {
    expect(isValidIsoDate("2026-02-28")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("18-12-2026")).toBe(false);
  });

  it("resolves all 11 date range presets accurately in IST", () => {
    const today = "2026-12-18";
    expect(DATE_PRESETS.length).toBe(11);
    expect(resolveDatePresetRange("today", null, null, today)).toEqual({ from: "2026-12-18", to: "2026-12-18" });
    expect(resolveDatePresetRange("yesterday", null, null, today)).toEqual({ from: "2026-12-17", to: "2026-12-17" });
    expect(resolveDatePresetRange("dayBeforeYesterday", null, null, today)).toEqual({ from: "2026-12-16", to: "2026-12-16" });
    expect(resolveDatePresetRange("last7", null, null, today)).toEqual({ from: "2026-12-12", to: "2026-12-18" });
    expect(resolveDatePresetRange("last30", null, null, today)).toEqual({ from: "2026-11-19", to: "2026-12-18" });
    expect(resolveDatePresetRange("last60", null, null, today)).toEqual({ from: "2026-10-20", to: "2026-12-18" });
    expect(resolveDatePresetRange("currentMonth", null, null, today)).toEqual({ from: "2026-12-01", to: "2026-12-18" });
    expect(resolveDatePresetRange("previousMonth", null, null, today)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(resolveDatePresetRange("thisYear", null, null, today)).toEqual({ from: "2026-01-01", to: "2026-12-18" });
    expect(resolveDatePresetRange("previousYear", null, null, today)).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(resolveDatePresetRange("custom", "2026-01-05", "2026-01-10", today)).toEqual({ from: "2026-01-05", to: "2026-01-10" });
  });
});
