"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera, CameraOff, Keyboard, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Controls = { stop: () => void };

export function QrScanner() {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<Controls | null>(null);
  const busyRef = useRef(false);
  const [scanning, setScanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [resolving, setResolving] = useState(false);

  useEffect(() => {
    return () => controlsRef.current?.stop();
  }, []);

  async function stopCamera() {
    controlsRef.current?.stop();
    controlsRef.current = null;
    setScanning(false);
  }

  async function resolve(payload: { token?: string; code?: string }) {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const params = new URLSearchParams();
      if (payload.token) params.set("token", payload.token);
      if (payload.code) params.set("code", payload.code);
      const res = await fetch(`/api/scan/resolve?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Employee not found");
        busyRef.current = false;
        return;
      }
      toast.success(`${data.employee.fullName} (${data.employee.employeeCode})`);
      await stopCamera();
      router.push(data.redirectTo);
    } catch {
      toast.error("Network error while resolving the code");
      busyRef.current = false;
    }
  }

  async function startCamera() {
    setError(null);
    setStarting(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("unsupported");
      }
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const reader = new BrowserMultiFormatReader();
      const controls = await reader.decodeFromVideoDevice(undefined, videoRef.current!, (result) => {
        if (!result) return;
        const text = result.getText();
        const token = text.split("/").filter(Boolean).pop() ?? text;
        void resolve({ token });
      });
      controlsRef.current = controls;
      setScanning(true);
    } catch (e) {
      const message =
        e instanceof Error && (e.name === "NotAllowedError" || /permission/i.test(e.message))
          ? "Camera access was denied. Allow camera access in your browser or use the manual employee ID search below."
          : "Could not start the camera on this device. Use the manual employee ID search below.";
      setError(message);
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Scan employee QR</h2>
            <p className="text-xs text-slate-500">Point the employee identity card QR at the camera.</p>
          </div>
          {scanning ? (
            <Button variant="outline" size="sm" onClick={stopCamera}>
              <CameraOff className="h-3.5 w-3.5" /> Stop camera
            </Button>
          ) : (
            <Button size="sm" loading={starting} onClick={startCamera}>
              <Camera className="h-3.5 w-3.5" /> Start camera
            </Button>
          )}
        </div>
        <div className="theme-dark relative aspect-[4/3] w-full bg-slate-900">
          <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
          {!scanning ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-400">
              <ScanLine className="h-12 w-12" />
              <p className="text-sm">Camera preview</p>
              <p className="max-w-xs text-center text-xs text-slate-500">
                The scanner reads the secure employee QR token. No employee data is stored in the QR itself.
              </p>
            </div>
          ) : (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-48 w-48 rounded-xl border-2 border-raw-white/80 shadow-[0_0_0_9999px_rgba(15,23,42,0.35)]" />
            </div>
          )}
        </div>
        {error ? (
          <div className="border-t border-amber-100 bg-amber-50 px-5 py-3 text-xs text-amber-800">{error}</div>
        ) : null}
      </div>

      <div className="card p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Keyboard className="h-4 w-4 text-slate-400" /> Manual employee ID search
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Use this when the camera is unavailable. Only authorised HR users can open employee records.
        </p>
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!manualCode.trim()) {
              toast.error("Enter an employee ID");
              return;
            }
            setResolving(true);
            resolve({ code: manualCode.trim().toUpperCase() }).finally(() => setResolving(false));
          }}
        >
          <Input
            placeholder="e.g. BSC0001"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value.toUpperCase())}
            className="font-mono"
          />
          <Button type="submit" className="w-full" loading={resolving}>
            Open employee record
          </Button>
        </form>
        <div className="mt-5 rounded-lg bg-slate-50 px-3 py-3 text-xs leading-relaxed text-slate-600">
          <p className="font-medium text-slate-700">QR security</p>
          <p className="mt-1">
            Every QR code contains only a random, revocable token. Employee documents, bank details, Aadhaar and PAN
            are never encoded in the QR and require HR login to view.
          </p>
        </div>
      </div>
    </div>
  );
}
