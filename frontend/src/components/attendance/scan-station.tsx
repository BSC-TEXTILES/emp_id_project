"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, CameraOff, CheckCircle2, ImageUp, Keyboard, LogIn, LogOut, MapPin, MapPinOff, Repeat, ScanLine, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import { cn } from "@bsc/backend/lib/utils";
import { tokenFromQrText, type ScanResult, type WorkingStatus } from "@bsc/backend/lib/attendance/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VerifiedDigitalIdCard } from "@/components/security/verified-id-card";
import { apiGet, apiSend, ErrorBanner, Skeleton, StoreSelect, dateTimeSec, time, type AttendanceMeta } from "./shared";

type Outcome = {
  ok: boolean;
  result: ScanResult;
  title: string;
  message: string;
  scanId: number;
  transactionUid?: string;
  module?: string;
  purpose?: string;
  failureReason?: string | null;
  scanType?: "ENTRY" | "EXIT" | "VERIFY";
  verificationStatus?: "SUCCESS" | "FAILED";
  scannedAt: string;
  store: { id: number; code: string; name: string };
  scannedBy?: { id: number; name: string; roleCode: string; sessionId: string | null };
  device?: string | null;
  ip?: string | null;
  locationStatus?: "GRANTED" | "DENIED" | "UNAVAILABLE" | "OFF";
  geo?: { latitude: number; longitude: number; accuracy: number | null } | null;
  employee: {
    id: number;
    employeeCode: string;
    fullName: string;
    designation: string | null;
    department: string | null;
    section: string | null;
    storeCode: string | null;
    storeName: string | null;
    statusCode: string;
    statusName: string | null;
    photoUrl: string;
    qrVerified?: boolean;
  } | null;
  workingStatus: WorkingStatus | null;
  attendance: { date: string; status: string; checkInAt: string | null; checkOutAt: string | null } | null;
  verification: "VERIFIED" | "REFUSED" | "INVALID";
};

type Mode = "AUTO" | "CHECK_IN" | "CHECK_OUT" | "VERIFY";
type GeoState = { status: "off" | "asking" | "on" | "denied" | "unavailable"; fix: { latitude: number; longitude: number; accuracy: number } | null };

const STORE_KEY = "bsc_scan_store";
const SAME_CODE_PAUSE_MS = 6000;

function beep(ok: boolean) {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = ok ? 880 : 220;
    gain.gain.value = 0.08;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.15 : 0.4));
    osc.onended = () => void ctx.close();
  } catch {
    // Audio is optional.
  }
}

export function ScanStation() {
  const [meta, setMeta] = useState<AttendanceMeta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [storeId, setStoreId] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>("AUTO");
  const [scanning, setScanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [recent, setRecent] = useState<Outcome[]>([]);
  const [manual, setManual] = useState("");
  const [geo, setGeo] = useState<GeoState>({ status: "off", fix: null });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);
  const busyRef = useRef(false);
  const lastCodeRef = useRef<{ text: string; at: number } | null>(null);
  const watchRef = useRef<number | null>(null);
  const stateRef = useRef({ storeId, mode, geo });
  stateRef.current = { storeId, mode, geo };

  useEffect(() => {
    apiGet<AttendanceMeta>("/api/attendance/meta")
      .then((m) => {
        setMeta(m);
        const saved = Number(window.localStorage.getItem(STORE_KEY));
        const usable = m.stores.filter((s) => s.isActive);
        const pick = m.defaultStoreId ?? (usable.some((s) => s.id === saved) ? saved : usable.length === 1 ? usable[0].id : null);
        setStoreId(pick);
      })
      .catch((e) => setMetaError(e instanceof Error ? e.message : "Could not load the scanner settings"));
    return () => {
      controlsRef.current?.stop();
      if (watchRef.current !== null) navigator.geolocation?.clearWatch(watchRef.current);
    };
  }, []);

  const submit = useCallback(async (payload: { token?: string; code?: string }) => {
    const { storeId: sid, mode: m, geo: g } = stateRef.current;
    if (!sid) {
      setRequestError("Select the store this scanner is at before scanning.");
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setRequestError(null);
    try {
      const geoStatus =
        g.status === "on" && g.fix
          ? "GRANTED"
          : g.status === "denied"
            ? "DENIED"
            : g.status === "unavailable"
              ? "UNAVAILABLE"
              : "OFF";
      const result = await apiSend<Outcome>("/api/attendance/scan", "POST", {
        ...payload,
        locationId: sid,
        mode: m,
        geoStatus,
        geo: g.status === "on" && g.fix ? { latitude: g.fix.latitude, longitude: g.fix.longitude, accuracy: g.fix.accuracy } : null,
      });
      setOutcome(result);
      setRecent((list) => [result, ...list].slice(0, 6));
      beep(result.ok);
    } catch (e) {
      setRequestError(e instanceof Error ? e.message : "The scan could not be processed");
      beep(false);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  async function startCamera() {
    setCameraError(null);
    setStarting(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("unsupported");
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const reader = new BrowserMultiFormatReader();
      controlsRef.current = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" } } },
        videoRef.current!,
        (res) => {
          if (!res) return;
          const text = res.getText();
          const now = Date.now();
          // The camera reads the same card many times a second: act once.
          if (lastCodeRef.current && lastCodeRef.current.text === text && now - lastCodeRef.current.at < SAME_CODE_PAUSE_MS) return;
          lastCodeRef.current = { text, at: now };
          void submit({ token: tokenFromQrText(text) });
        },
      );
      setScanning(true);
    } catch (e) {
      const denied = e instanceof Error && (e.name === "NotAllowedError" || /permission/i.test(e.message));
      setCameraError(
        denied
          ? "Camera access was denied. Allow camera access for this site in the browser settings, then start the camera again."
          : "The camera could not be started on this device. Check that no other app is using it.",
      );
    } finally {
      setStarting(false);
    }
  }

  function stopCamera() {
    controlsRef.current?.stop();
    controlsRef.current = null;
    setScanning(false);
  }

  async function scanQrImage(file: File) {
    setCameraError(null);
    setRequestError(null);
    const url = URL.createObjectURL(file);
    try {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const reader = new BrowserMultiFormatReader();
      const res = await reader.decodeFromImageUrl(url);
      const token = tokenFromQrText(res.getText());
      if (!token) throw new Error("No QR token found");
      await submit({ token });
    } catch {
      setCameraError("Could not read a QR code from that image. Try a clearer photo of the ID card QR.");
      beep(false);
    } finally {
      URL.revokeObjectURL(url);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function toggleGeo() {
    if (geo.status === "on" || geo.status === "asking") {
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
      setGeo({ status: "off", fix: null });
      return;
    }
    if (!navigator.geolocation) {
      setGeo({ status: "unavailable", fix: null });
      return;
    }
    setGeo({ status: "asking", fix: null });
    // The browser asks the operator for permission; nothing is recorded unless it is granted.
    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => setGeo({ status: "on", fix: { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy) } }),
      (err) => {
        if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
        watchRef.current = null;
        setGeo({ status: err.code === err.PERMISSION_DENIED ? "denied" : "unavailable", fix: null });
      },
      { enableHighAccuracy: true, maximumAge: 60_000, timeout: 20_000 },
    );
  }

  if (metaError) return <ErrorBanner message={metaError} />;
  if (!meta) return <Skeleton className="h-96 w-full" />;

  const usableStores = meta.stores.filter((s) => s.isActive);
  const lockedStore = meta.defaultStoreId !== null;
  const store = meta.stores.find((s) => s.id === storeId) ?? null;

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="card flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Store</span>
          {lockedStore && store ? (
            <span className="rounded-md bg-brand-50 px-2.5 py-1 text-sm font-semibold text-brand-800">
              {store.code} – {store.name}
            </span>
          ) : (
            <StoreSelect
              stores={meta.stores}
              value={storeId}
              allowAll={false}
              onChange={(id) => {
                setStoreId(id);
                if (id) window.localStorage.setItem(STORE_KEY, String(id));
              }}
            />
          )}
          {!storeId ? <span className="text-xs text-amber-700">Select a store to start</span> : null}
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1" role="radiogroup" aria-label="Scan mode">
          {(
            [
              ["AUTO", "Auto", Repeat],
              ["CHECK_IN", "Entry", LogIn],
              ["CHECK_OUT", "Exit", LogOut],
              ["VERIFY", "Verify Only", ShieldCheck],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={mode === value}
              onClick={() => setMode(value)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium",
                mode === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
              )}
            >
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>
        {meta.settings.captureLocation !== "off" ? (
          <button
            type="button"
            onClick={toggleGeo}
            aria-pressed={geo.status === "on"}
            className={cn(
              "ml-auto flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-inset",
              geo.status === "on" ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50",
            )}
            title="Device GPS shows where this scanner is. It does not prove the employee is at their assigned store."
          >
            {geo.status === "on" ? <MapPin className="h-3.5 w-3.5" /> : <MapPinOff className="h-3.5 w-3.5" />}
            {geo.status === "on"
              ? `Device location on (±${geo.fix?.accuracy ?? "?"} m)`
              : geo.status === "asking"
                ? "Waiting for location permission…"
                : geo.status === "denied"
                  ? "Location permission denied"
                  : geo.status === "unavailable"
                    ? "Location unavailable"
                    : "Record device location"}
          </button>
        ) : null}
      </div>

      {usableStores.length === 0 ? <ErrorBanner message="No active store is available to you. Ask an administrator to assign your store." /> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* Camera */}
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">Scan ID card QR</p>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                aria-label="Scan QR from image file"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void scanQrImage(f);
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!storeId || busy}
                onClick={() => fileInputRef.current?.click()}
                title="Upload or capture a photo of an ID card QR code"
              >
                <ImageUp className="h-3.5 w-3.5" /> Scan image
              </Button>
              {scanning ? (
                <Button variant="outline" size="sm" onClick={stopCamera}>
                  <CameraOff className="h-3.5 w-3.5" /> Stop camera
                </Button>
              ) : (
                <Button size="sm" loading={starting} onClick={startCamera} disabled={!storeId}>
                  <Camera className="h-3.5 w-3.5" /> Start camera
                </Button>
              )}
            </div>
          </div>
          <div className="theme-dark relative aspect-square w-full bg-slate-900 sm:aspect-[4/3]">
            <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
            {!scanning ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-slate-400">
                <ScanLine className="h-12 w-12" />
                <p className="text-sm">Start the camera and hold the ID card QR code in the frame.</p>
              </div>
            ) : (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className={cn("h-52 w-52 rounded-xl border-2 shadow-[0_0_0_9999px_rgba(15,23,42,0.35)]", busy ? "border-amber-300" : "border-raw-white/80")} />
              </div>
            )}
          </div>
          {cameraError ? <div className="border-t border-amber-100 bg-amber-50 px-4 py-3 text-xs text-amber-800">{cameraError}</div> : null}
          {meta.permissions.manualEntry ? (
            <form
              className="flex gap-2 border-t border-slate-100 px-4 py-3"
              onSubmit={(e) => {
                e.preventDefault();
                const code = manual.trim().toUpperCase();
                if (!code) return;
                void submit({ code }).then(() => setManual(""));
              }}
            >
              <Keyboard className="mt-2.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
              <Input
                aria-label="Employee ID (manual entry)"
                placeholder="Employee ID (HR / Admin only)"
                value={manual}
                onChange={(e) => setManual(e.target.value.toUpperCase())}
                className="font-mono"
              />
              <Button type="submit" variant="secondary" loading={busy} disabled={!storeId}>
                Submit
              </Button>
            </form>
          ) : null}
        </div>

        {/* Result */}
        <ResultPanel outcome={outcome} busy={busy} error={requestError} />
      </div>

      {recent.length > 1 ? (
        <div className="card px-4 py-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Recent scans on this device</p>
          <ul className="divide-y divide-slate-100 text-sm">
            {recent.slice(1).map((r) => (
              <li key={r.scanId} className="flex items-center gap-3 py-1.5">
                {r.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-red-500" />}
                <span className="font-medium text-slate-800">{r.employee?.fullName ?? "Unknown card"}</span>
                <span className="font-mono text-xs text-slate-500">{r.employee?.employeeCode}</span>
                <span className="text-xs text-slate-500">{r.title}</span>
                <span className="ml-auto font-mono text-xs tabular-nums text-slate-500">{time(r.scannedAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {meta.permissions.view ? (
        <p className="text-xs text-slate-500">
          Full verification, attendance history and alerts are on the{" "}
          <Link href="/dashboard/attendance" className="font-medium text-brand-700 hover:underline">
            Attendance &amp; Live Status dashboard
          </Link>
          .
        </p>
      ) : null}
    </div>
  );
}

function ResultPanel({ outcome, busy, error }: { outcome: Outcome | null; busy: boolean; error: string | null }) {
  if (error) {
    return (
      <div className="card flex min-h-[20rem] flex-col items-center justify-center gap-3 border-red-200 bg-red-50 px-6 text-center">
        <ShieldAlert className="h-10 w-10 text-red-500" />
        <p className="text-base font-semibold text-red-800">Scan not processed</p>
        <p className="text-sm text-red-700">{error}</p>
      </div>
    );
  }
  if (!outcome) {
    return (
      <div className="card flex min-h-[20rem] flex-col items-center justify-center gap-2 px-6 text-center text-slate-500">
        <ScanLine className="h-10 w-10 text-slate-300" />
        <p className="text-sm font-medium">{busy ? "Verifying…" : "Waiting for a scan"}</p>
        <p className="max-w-xs text-xs">The employee&apos;s photograph and working status appear here after a scan.</p>
      </div>
    );
  }
  const tone = outcome.ok
    ? "border-emerald-300 bg-emerald-50 text-emerald-900"
    : outcome.verification === "VERIFIED"
      ? "border-amber-300 bg-amber-50 text-amber-900"
      : "border-red-300 bg-red-50 text-red-900";
  const Icon = outcome.ok ? CheckCircle2 : outcome.verification === "VERIFIED" ? ShieldAlert : XCircle;
  const e = outcome.employee;
  return (
    <div className={cn("card overflow-hidden", busy && "opacity-70")} aria-live="polite">
      <div className={cn("flex items-start gap-3 border-b px-4 py-3", tone)}>
        <Icon className="mt-0.5 h-6 w-6 shrink-0" />
        <div className="min-w-0">
          <p className="text-lg font-semibold leading-tight">{outcome.title}</p>
          <p className="text-sm">{outcome.message}</p>
        </div>
        <span className="ml-auto shrink-0 font-mono text-xs tabular-nums">{dateTimeSec(outcome.scannedAt)}</span>
      </div>
      {e ? (
        <div className="p-4">
          <VerifiedDigitalIdCard
            key={outcome.scanId}
            employee={e}
            workingStatus={outcome.workingStatus}
            attendance={outcome.attendance}
            scanLocationLabel={`${outcome.store.code} – ${outcome.store.name}`}
            scanMeta={{
              transactionUid: outcome.transactionUid,
              module: outcome.module,
              purpose: outcome.purpose,
              failureReason: outcome.failureReason,
              scannedAt: outcome.scannedAt,
              scanType: outcome.scanType,
              verificationStatus: outcome.verificationStatus,
              scannedByName: outcome.scannedBy?.name,
              scannedById: outcome.scannedBy?.id,
              locationStatus: outcome.locationStatus,
              geo: outcome.geo,
              device: outcome.device,
              ip: outcome.ip,
            }}
          />
        </div>
      ) : (
        <div className="px-4 py-6 text-center text-sm text-slate-500">
          {outcome.verification === "INVALID" ? "No employee could be identified from this card." : "Employee details are not shown for this card."}
        </div>
      )}
    </div>
  );
}
