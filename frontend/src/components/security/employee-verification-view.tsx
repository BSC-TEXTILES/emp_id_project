"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Camera, CameraOff, ImageUp, LogIn, LogOut, MapPin, MapPinOff, ScanLine, Search, ShieldAlert, ShieldCheck } from "lucide-react";
import { cn } from "@bsc/backend/lib/utils";
import { tokenFromQrText, type WorkingStatus } from "@bsc/backend/lib/attendance/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VerifiedDigitalIdCard } from "@/components/security/verified-id-card";
import { apiGet, apiSend, ErrorBanner, Skeleton, StoreSelect, type AttendanceMeta } from "@/components/attendance/shared";

type VerifyResponse = {
  transactionUid: string;
  scanId: number;
  module: string;
  purpose: string;
  scannedAt: string;
  matchedBy: string;
  qrVerified: boolean;
  verificationStatus: "SUCCESS" | "FAILED";
  failureReason: string | null;
  locationStatus: "GRANTED" | "DENIED" | "UNAVAILABLE" | "OFF";
  scannedBy: { id: number; name: string; roleCode: string; sessionId: string | null };
  employee: {
    id: number;
    employeeCode: string;
    fullName: string;
    statusCode: string;
    statusName: string | null;
    designation: string | null;
    department: string | null;
    section: string | null;
    storeCode: string | null;
    storeName: string | null;
    photoUrl: string;
  };
  workingStatus: WorkingStatus;
  todayAttendance: { status: string; checkInAt: string | null; checkOutAt: string | null } | null;
};

type GeoState = { status: "off" | "asking" | "on" | "denied" | "unavailable"; fix: { latitude: number; longitude: number; accuracy: number } | null };

export function EmployeeVerificationView() {
  const sp = useSearchParams();
  const [meta, setMeta] = useState<AttendanceMeta | null>(null);
  const [storeId, setStoreId] = useState<number | null>(null);
  const [queryText, setQueryText] = useState("");
  const [busy, setBusy] = useState(false);
  const [txBusy, setTxBusy] = useState<"CHECK_IN" | "CHECK_OUT" | null>(null);
  const [scanning, setScanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verified, setVerified] = useState<VerifyResponse | null>(null);
  const [lastToken, setLastToken] = useState<string | null>(null);
  const [geo, setGeo] = useState<GeoState>({ status: "off", fix: null });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);
  const watchRef = useRef<number | null>(null);

  const geoPayload = useCallback(() => {
    const geoStatus =
      geo.status === "on" && geo.fix
        ? "GRANTED"
        : geo.status === "denied"
          ? "DENIED"
          : geo.status === "unavailable"
            ? "UNAVAILABLE"
            : "OFF";
    return {
      geoStatus,
      geo: geo.status === "on" && geo.fix ? { latitude: geo.fix.latitude, longitude: geo.fix.longitude, accuracy: geo.fix.accuracy } : null,
    };
  }, [geo]);

  const runVerify = useCallback(
    async (payload: { token?: string; q?: string }) => {
      setBusy(true);
      setVerifyError(null);
      try {
        const g = geoPayload();
        const res = await apiSend<VerifyResponse>("/api/security/verify", "POST", {
          ...payload,
          locationId: storeId ?? undefined,
          geoStatus: g.geoStatus,
          geo: g.geo,
        });
        setVerified(res);
        setLastToken(payload.token ?? null);
      } catch (e) {
        setVerified(null);
        setVerifyError(e instanceof Error ? e.message : "No Employee Found");
      } finally {
        setBusy(false);
      }
    },
    [geoPayload, storeId],
  );

  useEffect(() => {
    apiGet<AttendanceMeta>("/api/attendance/meta")
      .then((m) => {
        setMeta(m);
        const usable = m.stores.filter((s) => s.isActive);
        setStoreId(m.defaultStoreId ?? (usable.length === 1 ? usable[0].id : usable[0]?.id ?? null));
      })
      .catch(() => undefined);

    const tokenParam = sp.get("token");
    const codeParam = sp.get("code");
    if (tokenParam) {
      void runVerify({ token: tokenParam });
    } else if (codeParam) {
      setQueryText(codeParam);
      void runVerify({ q: codeParam });
    }

    return () => {
      controlsRef.current?.stop();
      if (watchRef.current !== null) navigator.geolocation?.clearWatch(watchRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
          const token = tokenFromQrText(res.getText());
          if (!token) return;
          controlsRef.current?.stop();
          controlsRef.current = null;
          setScanning(false);
          void runVerify({ token });
        },
      );
      setScanning(true);
    } catch {
      setCameraError("Camera could not be opened. Use exact Employee ID / Mobile lookup or image upload.");
    } finally {
      setStarting(false);
    }
  }

  function stopCamera() {
    controlsRef.current?.stop();
    controlsRef.current = null;
    setScanning(false);
  }

  async function scanImage(file: File) {
    const url = URL.createObjectURL(file);
    try {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const res = await new BrowserMultiFormatReader().decodeFromImageUrl(url);
      await runVerify({ token: tokenFromQrText(res.getText()) });
    } catch {
      setVerifyError("Could not read a valid QR code from that image.");
    } finally {
      URL.revokeObjectURL(url);
      if (fileRef.current) fileRef.current.value = "";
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

  async function recordMovement(mode: "CHECK_IN" | "CHECK_OUT") {
    if (!verified || !storeId) {
      toast.error("Select an active gate / store first");
      return;
    }
    setTxBusy(mode);
    try {
      const g = geoPayload();
      const payload = lastToken ? { token: lastToken } : { code: verified.employee.employeeCode };
      const outcome = await apiSend<{ ok: boolean; title: string; message: string }>("/api/attendance/scan", "POST", {
        ...payload,
        locationId: storeId,
        mode,
        geoStatus: g.geoStatus,
        geo: g.geo,
      });
      if (outcome.ok) toast.success(outcome.message);
      else toast.warning(outcome.message);
      await runVerify(lastToken ? { token: lastToken } : { q: verified.employee.employeeCode });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not record movement");
    } finally {
      setTxBusy(null);
    }
  }

  if (!meta) return <Skeleton className="h-64 w-full" />;

  const store = meta.stores.find((s) => s.id === storeId) ?? null;

  return (
    <div className="space-y-5">
      {/* Top Gate / Exact Lookup Bar */}
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-500">Gate / Store</span>
            {meta.defaultStoreId && store ? (
              <span className="rounded-md bg-brand-50 px-2.5 py-1 text-sm font-semibold text-brand-800">
                {store.code} – {store.name}
              </span>
            ) : (
              <StoreSelect stores={meta.stores} value={storeId} allowAll={false} onChange={setStoreId} />
            )}
          </div>

          <button
            type="button"
            onClick={toggleGeo}
            className={cn(
              "ml-auto flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-inset",
              geo.status === "on" ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50",
            )}
          >
            {geo.status === "on" ? <MapPin className="h-3.5 w-3.5" /> : <MapPinOff className="h-3.5 w-3.5" />}
            {geo.status === "on"
              ? `GPS On (±${geo.fix?.accuracy ?? "?"}m)`
              : geo.status === "denied"
                ? "Location denied"
                : geo.status === "asking"
                  ? "Requesting GPS..."
                  : "Capture GPS"}
          </button>
        </div>

        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!queryText.trim()) return;
            void runVerify({ q: queryText.trim() });
          }}
        >
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              className="pl-9"
              placeholder="Enter EXACT Employee ID, Registered Mobile Number, Full Name, or QR Token"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
            />
          </div>
          <Button type="submit" loading={busy}>
            <ShieldCheck className="h-4 w-4" /> Verify Exact Employee
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void scanImage(f);
            }}
          />
          <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} disabled={busy}>
            <ImageUp className="h-4 w-4" /> Scan QR Image
          </Button>
          {scanning ? (
            <Button type="button" variant="outline" onClick={stopCamera}>
              <CameraOff className="h-4 w-4" /> Stop Camera
            </Button>
          ) : (
            <Button type="button" variant="outline" onClick={startCamera} loading={starting}>
              <Camera className="h-4 w-4" /> Camera QR Scan
            </Button>
          )}
        </form>
        {cameraError ? <ErrorBanner message={cameraError} /> : null}
      </div>

      {scanning ? (
        <div className="card overflow-hidden p-3">
          <div className="theme-dark relative mx-auto aspect-video max-w-md overflow-hidden rounded-xl bg-slate-900">
            <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
          </div>
        </div>
      ) : null}

      {verifyError ? (
        <div className="card flex items-start gap-3 border-red-200 bg-red-50 p-5 text-red-900">
          <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-red-600" />
          <div>
            <p className="text-base font-bold">Verification Failed</p>
            <p className="mt-0.5 text-sm">{verifyError}</p>
          </div>
        </div>
      ) : null}

      {verified ? (
        <div className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Verified Employee Digital ID Card</h2>
              <p className="text-xs text-slate-500">Matched strictly by {verified.matchedBy.replace(/_/g, " ")}</p>
            </div>
            {verified.employee.statusCode === "ACTIVE" && storeId && (lastToken || meta.permissions.manualEntry) ? (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => recordMovement("CHECK_IN")} loading={txBusy === "CHECK_IN"}>
                  <LogIn className="h-3.5 w-3.5" /> Record Entry
                </Button>
                <Button size="sm" variant="outline" onClick={() => recordMovement("CHECK_OUT")} loading={txBusy === "CHECK_OUT"}>
                  <LogOut className="h-3.5 w-3.5" /> Record Exit
                </Button>
              </div>
            ) : null}
          </div>

          <VerifiedDigitalIdCard
            employee={{ ...verified.employee, qrVerified: verified.qrVerified }}
            workingStatus={verified.workingStatus}
            attendance={
              verified.todayAttendance
                ? { date: new Date().toISOString().slice(0, 10), ...verified.todayAttendance }
                : null
            }
            scanLocationLabel={store ? `${store.code} – ${store.name}` : undefined}
            scanMeta={{
              transactionUid: verified.transactionUid,
              module: verified.module,
              purpose: verified.purpose,
              failureReason: verified.failureReason,
              scannedAt: verified.scannedAt,
              verificationStatus: verified.verificationStatus,
              scannedByName: verified.scannedBy.name,
              scannedById: verified.scannedBy.id,
              locationStatus: verified.locationStatus,
            }}
          />
        </div>
      ) : !verifyError ? (
        <div className="card flex flex-col items-center justify-center px-6 py-16 text-center text-slate-500">
          <ScanLine className="h-10 w-10 text-slate-300" />
          <p className="mt-2 text-sm font-medium text-slate-700">Ready for Employee Verification</p>
          <p className="mt-1 max-w-md text-xs">
            Scan the ID card QR or enter an exact Employee ID, registered mobile number, or full name. Unrelated records are never shown.
          </p>
        </div>
      ) : null}
    </div>
  );
}
