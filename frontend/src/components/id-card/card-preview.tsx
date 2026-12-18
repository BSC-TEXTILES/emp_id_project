"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";

export type CardSide = "front" | "back";
export type CardMode = "finished" | "print";
type CardActionHotspot = {
  kind: "instagram" | "facebook" | "employee_login";
  label: string;
  url: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
};

/** Card artwork served by the API (same layout as the print PDF). */
export function cardSvgUrl(employeeId: number, side: CardSide, mode: CardMode, version: string | number = 0): string {
  return `/api/employees/${employeeId}/qr-card?format=svg&side=${side}&mode=${mode}&v=${encodeURIComponent(String(version))}`;
}

/**
 * One side of the ID card. Shown at true physical size by default
 * (55 × 85 mm finished, 61 × 91 mm with bleed); `scale` enlarges it on screen.
 */
export function CardSidePreview({
  employeeId,
  side,
  mode = "finished",
  version = 0,
  scale = 1,
  className,
  alt,
}: {
  employeeId: number;
  side: CardSide;
  mode?: CardMode;
  version?: string | number;
  scale?: number;
  className?: string;
  alt?: string;
}) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const key = `${employeeId}-${side}-${mode}-${version}`;
  const [loadedKey, setLoadedKey] = useState<string>("");
  const [actions, setActions] = useState<CardActionHotspot[]>([]);
  const current = loadedKey === key ? state : "loading";
  const w = (mode === "finished" ? 55 : 61) * scale;
  const h = (mode === "finished" ? 85 : 91) * scale;

  useEffect(() => {
    if (side !== "back") {
      setActions([]);
      return;
    }
    let cancelled = false;
    fetch(`/api/employees/${employeeId}/qr-card?format=actions&side=back&mode=${mode}&v=${encodeURIComponent(String(version))}`, {
      credentials: "same-origin",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { actions?: CardActionHotspot[] } | null) => {
        if (!cancelled && data?.actions) setActions(data.actions);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [employeeId, side, mode, version]);

  return (
    <div
      className={cn("relative shrink-0", mode === "finished" ? "rounded-[3.2mm] shadow-overlay ring-1 ring-slate-200" : "shadow-raised ring-1 ring-slate-200", className)}
      style={{ width: `${w}mm`, height: `${h}mm`, borderRadius: mode === "finished" ? `${3.18 * scale}mm` : undefined }}
    >
      {current === "loading" ? <div className="absolute inset-0 animate-pulse rounded-[inherit] bg-slate-100" aria-hidden /> : null}
      {current === "error" ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-[inherit] bg-slate-50 p-3 text-center text-xs text-slate-500">
          <AlertTriangle className="h-5 w-5 text-amber-500" />
          Preview unavailable. Refresh the page or check your access to ID cards.
        </div>
      ) : null}
      <img
        key={key}
        src={cardSvgUrl(employeeId, side, mode, version)}
        alt={alt ?? `ID card ${side}`}
        width={Math.round(w * 3.78)}
        height={Math.round(h * 3.78)}
        decoding="async"
        className={cn("block h-full w-full rounded-[inherit] transition-opacity", current === "ready" ? "opacity-100" : "opacity-0")}
        onLoad={() => {
          setLoadedKey(key);
          setState("ready");
        }}
        onError={() => {
          setLoadedKey(key);
          setState("error");
        }}
      />
      {current === "ready" &&
        actions.map((act) => (
          <a
            key={act.kind}
            href={act.url}
            target={act.kind === "employee_login" ? "_self" : "_blank"}
            rel={act.kind === "employee_login" ? undefined : "noopener noreferrer"}
            title={act.label}
            aria-label={act.label}
            style={{
              left: `${act.leftPct}%`,
              top: `${act.topPct}%`,
              width: `${act.widthPct}%`,
              height: `${act.heightPct}%`,
            }}
            className="absolute z-10 rounded-full transition hover:ring-2 hover:ring-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          />
        ))}
    </div>
  );
}

/**
 * Downloads one side as a 300 DPI PNG (61 × 91 mm with bleed = 720 × 1075 px),
 * rasterised in the browser from the same SVG artwork as the preview.
 */
export async function downloadCardPng(employeeId: number, side: CardSide, fileBase: string): Promise<void> {
  const res = await fetch(cardSvgUrl(employeeId, side, "print", Date.now()) + "&guides=0", { credentials: "same-origin" });
  if (!res.ok) throw new Error(res.status === 403 ? "You do not have access to this ID card" : "Could not load the card artwork");
  const svg = await res.text();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("The browser could not render the card artwork"));
      img.src = url;
    });
    const dpi = 300;
    const width = Math.round((61 / 25.4) * dpi);
    const height = Math.round((91 / 25.4) * dpi);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not supported in this browser");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("PNG export failed");
    triggerDownload(blob, `${fileBase}_${side === "front" ? "Front" : "Back"}_300dpi.png`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function triggerDownload(blob: Blob, fileName: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

export function fileNameFromResponse(res: Response, fallback: string): string {
  const cd = res.headers.get("content-disposition") ?? "";
  const m = cd.match(/filename="?([^";]+)"?/i);
  return m?.[1] ?? fallback;
}
