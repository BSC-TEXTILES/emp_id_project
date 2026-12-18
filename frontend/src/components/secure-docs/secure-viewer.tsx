"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, EyeOff, FileWarning, Loader2, Lock, Printer, ShieldCheck, X } from "lucide-react";
import { cn } from "@bsc/backend/lib/utils";
import { Button } from "@/components/ui/button";
import { api, ApiRequestError, fileNameFrom, saveBlob } from "@/lib/api-client";

type OpenResult = {
  token: string;
  expiresAt: string;
  document: { title: string; kind: "PDF" | "SHEET" | "IMAGE"; category: string; periodLabel: string | null; size: number };
  canDownload: boolean;
  canPrint: boolean;
  via: "RECIPIENT" | "ADMIN" | "UPLOADER";
  watermark: string;
};

type SheetPreview = { sheets: { name: string; columns: number; rows: string[][]; truncated: boolean; totalRows: number }[] };

/** The real stages of opening a document; the indicator follows them, not a timer. */
type Phase = "authorising" | "watermarking" | "rendering" | "ready" | "error";

const PHASES: { key: Phase; label: string }[] = [
  { key: "authorising", label: "Verifying your access" },
  { key: "watermarking", label: "Applying your personal watermark" },
  { key: "rendering", label: "Rendering securely" },
];

const HEARTBEAT_MS = 20_000;

function post(url: string, body: unknown, keepalive = false) {
  return fetch(url, {
    method: "POST",
    headers: { "x-requested-with": "bsc-hrms", "content-type": "application/json" },
    body: JSON.stringify(body),
    keepalive,
    cache: "no-store",
  });
}

/**
 * Secure in-app viewer. The browser never receives the stored original:
 * PDFs and images arrive already watermarked with the viewer's name, ID and
 * time; spreadsheets arrive as plain cell values. Download/print controls only
 * appear when the share allows them. Screenshots and photos cannot be blocked
 * by any web page; the watermark makes such copies traceable.
 */
export function SecureViewer({ share, document: documentUid, onClose }: { share?: string; document?: string; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>("authorising");
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<OpenResult | null>(null);
  const [sheet, setSheet] = useState<SheetPreview | null>(null);
  const [activeSheet, setActiveSheet] = useState(0);
  const [pageCount, setPageCount] = useState(0);
  const [seen, setSeen] = useState<Set<number>>(new Set());
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const pagesRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const tokenRef = useRef<string | null>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const activeSince = useRef<number>(Date.now());
  const pendingSeconds = useRef(0);

  const report = useCallback((event: string) => {
    const token = tokenRef.current;
    if (token) void post(`/api/secure-docs/view/${token}/heartbeat`, { seconds: 0, event }).catch(() => undefined);
  }, []);

  // Open: authorise, then fetch the watermarked rendition.
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    (async () => {
      try {
        const opened = await api<OpenResult>("/api/secure-docs/open", { body: share ? { share } : { document: documentUid } });
        if (cancelled) return;
        tokenRef.current = opened.token;
        setMeta(opened);
        setPhase("watermarking");
        const res = await fetch(`/api/secure-docs/view/${opened.token}`, { headers: { "x-requested-with": "bsc-hrms" }, cache: "no-store" });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new ApiRequestError(body?.error ?? "The document could not be opened", res.status);
        }
        if (cancelled) return;
        setPhase("rendering");
        if (opened.document.kind === "SHEET") {
          setSheet((await res.json()) as SheetPreview);
          setPhase("ready");
          return;
        }
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (opened.document.kind === "IMAGE") {
          objectUrl = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
          const img = new Image();
          img.onload = () => {
            const host = pagesRef.current;
            if (!host || cancelled) return;
            const canvas = window.document.createElement("canvas");
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            canvas.className = "mx-auto h-auto max-w-full rounded-md shadow-sm";
            canvas.getContext("2d")?.drawImage(img, 0, 0);
            host.replaceChildren(canvas);
            URL.revokeObjectURL(objectUrl!);
            objectUrl = null;
            setPageCount(1);
            setSeen(new Set([1]));
            setPhase("ready");
          };
          img.onerror = () => {
            setError("The image could not be displayed");
            setPhase("error");
          };
          img.src = objectUrl;
          return;
        }
        // PDF: rendered page by page onto canvases (no browser PDF toolbar, no text layer to copy).
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        const pdf = await pdfjs.getDocument({ data: bytes, disableAutoFetch: true, enableXfa: false }).promise;
        if (cancelled) return;
        setPageCount(pdf.numPages);
        const host = pagesRef.current;
        if (!host) return;
        host.replaceChildren();
        const scale = Math.min(2, (window.devicePixelRatio || 1) * 1.25);
        const observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              const el = entry.target as HTMLCanvasElement;
              const n = Number(el.dataset.page);
              if (entry.isIntersecting) {
                setSeen((prev) => (prev.has(n) ? prev : new Set(prev).add(n)));
                if (el.dataset.rendered !== "1") {
                  el.dataset.rendered = "1";
                  void pdf.getPage(n).then((page) => {
                    const viewport = page.getViewport({ scale });
                    el.width = viewport.width;
                    el.height = viewport.height;
                    const ctx = el.getContext("2d");
                    if (ctx) void page.render({ canvas: el, canvasContext: ctx, viewport }).promise;
                  });
                }
              }
            }
          },
          { root: scrollRef.current, rootMargin: "400px 0px", threshold: 0.35 },
        );
        // Placeholders sized like page 1 keep the scroll height stable while pages render lazily.
        const vp = (await pdf.getPage(1)).getViewport({ scale });
        for (let n = 1; n <= pdf.numPages; n++) {
          const canvas = window.document.createElement("canvas");
          canvas.dataset.page = String(n);
          canvas.width = vp.width;
          canvas.height = vp.height;
          canvas.className = "secure-page mx-auto mb-4 block h-auto w-full max-w-3xl rounded-md bg-white shadow-sm";
          host.appendChild(canvas);
          observer.observe(canvas);
        }
        observerRef.current = observer;
        setPhase("ready");
      } catch (e) {
        if (cancelled) return;
        const status = e instanceof ApiRequestError ? e.status : 0;
        setError(status === 404 ? "This document is not available to you. It may have been revoked, expired or never shared with you." : (e as Error).message);
        setPhase("error");
      }
    })();
    return () => {
      cancelled = true;
      observerRef.current?.disconnect();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [share, documentUid]);

  // Reading progress: pages actually seen (PDF) or how far the table was scrolled (sheet).
  useEffect(() => {
    if (pageCount) setProgress(Math.round((seen.size / pageCount) * 100));
  }, [seen, pageCount]);

  function onScroll() {
    if (meta?.document.kind !== "SHEET" || !scrollRef.current) return;
    const el = scrollRef.current;
    const pct = el.scrollHeight <= el.clientHeight ? 100 : Math.round(((el.scrollTop + el.clientHeight) / el.scrollHeight) * 100);
    setProgress((p) => Math.max(p, pct));
  }

  // Viewing-time heartbeat; pauses while the tab is hidden; closes the session on exit.
  useEffect(() => {
    if (phase !== "ready") return;
    activeSince.current = Date.now();
    function flush(ended = false) {
      const token = tokenRef.current;
      if (!token) return;
      const seconds = pendingSeconds.current + (document.hidden ? 0 : Math.round((Date.now() - activeSince.current) / 1000));
      pendingSeconds.current = 0;
      activeSince.current = Date.now();
      void post(`/api/secure-docs/view/${token}/heartbeat`, { seconds, ended }, ended)
        .then((res) => {
          if (res.status === 404 && !ended) {
            tokenRef.current = null;
            setError("Access to this document was revoked or has expired.");
            setPhase("error");
          }
        })
        .catch(() => undefined);
    }
    const timer = setInterval(() => flush(false), HEARTBEAT_MS);
    function onVisibility() {
      if (document.hidden) {
        pendingSeconds.current += Math.round((Date.now() - activeSince.current) / 1000);
        setPaused(true);
      } else {
        activeSince.current = Date.now();
      }
    }
    function onBlur() {
      setPaused(true);
    }
    function onPageHide() {
      flush(true);
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pagehide", onPageHide);
      flush(true);
    };
  }, [phase]);

  // Deterrents: no context menu, no drag, keyboard save/print/copy blocked unless allowed.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.key === "Escape") onClose();
      if (mod && k === "p" && !meta?.canPrint) {
        e.preventDefault();
        report("PRINT_BLOCKED");
      } else if (mod && k === "s") {
        e.preventDefault();
        report("SAVE_BLOCKED");
      } else if (mod && (k === "c" || k === "a") && !meta?.canDownload) {
        e.preventDefault();
        report("COPY_BLOCKED");
      }
    }
    window.addEventListener("keydown", onKey, true);
    document.body.classList.add("secure-viewer-open");
    if (meta?.canPrint) document.body.classList.add("secure-viewer-printable");
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.body.classList.remove("secure-viewer-open", "secure-viewer-printable");
    };
  }, [meta, onClose, report]);

  async function downloadCopy() {
    const token = tokenRef.current;
    if (!token || !meta) return;
    const res = await fetch(`/api/secure-docs/view/${token}?download=1`, { headers: { "x-requested-with": "bsc-hrms" }, cache: "no-store" });
    if (!res.ok) {
      setError("Download is not permitted for this document.");
      return;
    }
    saveBlob(await res.blob(), fileNameFrom(res, meta.document.title));
  }

  function printCopy() {
    report("PRINT");
    window.print();
  }

  const phaseIndex = PHASES.findIndex((p) => p.key === phase);
  const current = meta?.document.kind === "SHEET" ? sheet?.sheets[activeSheet] : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={meta ? `Secure viewer: ${meta.document.title}` : "Secure document viewer"}
      className="secure-viewer fixed inset-0 z-50 flex flex-col bg-slate-950/80 backdrop-blur-sm"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      onCopy={(e) => {
        if (!meta?.canDownload) {
          e.preventDefault();
          report("COPY_BLOCKED");
        }
      }}
    >
      <style>{`
        body.secure-viewer-open { overflow: hidden; }
        .secure-viewer, .secure-viewer * { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
        @media print {
          body.secure-viewer-open:not(.secure-viewer-printable) * { visibility: hidden !important; }
          body.secure-viewer-open:not(.secure-viewer-printable)::after { content: "Printing is not permitted for this document."; visibility: visible; position: fixed; top: 40%; left: 0; right: 0; text-align: center; font: 600 18px sans-serif; }
          body.secure-viewer-printable * { visibility: hidden; }
          body.secure-viewer-printable .secure-print-area, body.secure-viewer-printable .secure-print-area * { visibility: visible; }
          body.secure-viewer-printable .secure-print-area { position: absolute; inset: 0; overflow: visible !important; }
        }
        @keyframes secure-unlock { 0% { transform: translateY(0) } 40% { transform: translateY(-3px) rotate(-8deg) } 100% { transform: translateY(0) } }
        .secure-unlock { animation: secure-unlock 1.1s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .secure-unlock { animation: none; } }
      `}</style>

      {/* Header */}
      <div className="flex flex-wrap items-center gap-3 border-b border-white/10 bg-slate-900 px-4 py-3 text-white">
        <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{meta?.document.title ?? "Opening document…"}</p>
          <p className="truncate text-xs text-slate-300">
            {meta ? (meta.canDownload ? (meta.canPrint ? "View, download and print allowed" : "View and download allowed") : "View only · downloading, printing and copying are disabled") : "Secure viewer"}
            {meta?.via === "ADMIN" ? " · opened as administrator (logged)" : ""}
          </p>
        </div>
        {phase === "ready" && pageCount > 1 ? <span className="hidden text-xs text-slate-300 sm:inline">{seen.size} of {pageCount} pages read</span> : null}
        {meta?.canDownload && phase === "ready" ? (
          <Button size="sm" variant="secondary" onClick={() => void downloadCopy()}>
            <Download className="h-4 w-4" /> Download
          </Button>
        ) : null}
        {meta?.canPrint && phase === "ready" && meta.document.kind !== "SHEET" ? (
          <Button size="sm" variant="secondary" onClick={printCopy}>
            <Printer className="h-4 w-4" /> Print
          </Button>
        ) : null}
        <button type="button" onClick={onClose} className="rounded-md p-2 text-slate-300 hover:bg-white/10 hover:text-white" aria-label="Close viewer">
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Reading progress */}
      <div className="h-1 w-full bg-white/10" aria-hidden>
        <div className="h-full bg-emerald-400 transition-[width] duration-500 ease-out" style={{ width: `${phase === "ready" ? progress : ((phaseIndex + 1) / (PHASES.length + 1)) * 100}%` }} />
      </div>

      <div ref={scrollRef} onScroll={onScroll} className="secure-print-area relative flex-1 overflow-auto px-3 py-6 sm:px-6">
        {phase !== "ready" && phase !== "error" ? (
          <div className="mx-auto mt-16 w-full max-w-sm rounded-xl border border-white/10 bg-slate-900/90 p-6 text-white shadow-overlay">
            <Lock className="secure-unlock mx-auto h-9 w-9 text-emerald-400" aria-hidden />
            <ol className="mt-5 space-y-2.5" aria-live="polite">
              {PHASES.map((p, i) => (
                <li key={p.key} className={cn("flex items-center gap-2.5 text-sm transition-colors duration-300", i < phaseIndex ? "text-emerald-300" : i === phaseIndex ? "text-white" : "text-slate-500")}>
                  {i < phaseIndex ? <ShieldCheck className="h-4 w-4" /> : i === phaseIndex ? <Loader2 className="h-4 w-4 animate-spin" /> : <span className="h-4 w-4 rounded-full border border-slate-600" />}
                  {p.label}
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        {phase === "error" ? (
          <div className="mx-auto mt-16 max-w-md rounded-xl border border-red-400/30 bg-slate-900 p-6 text-center text-white">
            <FileWarning className="mx-auto h-9 w-9 text-red-400" aria-hidden />
            <p className="mt-3 text-sm">{error}</p>
            <Button className="mt-5" size="sm" variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
        ) : null}

        {/* PDF pages / image canvas */}
        <div ref={pagesRef} className={cn("relative", phase === "error" && "hidden", meta?.document.kind === "SHEET" && "hidden")} />

        {current ? (
          <div className="mx-auto max-w-6xl rounded-lg bg-white text-slate-800 shadow-sm">
            {sheet && sheet.sheets.length > 1 ? (
              <div className="flex gap-1 overflow-x-auto border-b border-slate-200 p-2" role="tablist">
                {sheet.sheets.map((s, i) => (
                  <button key={s.name} role="tab" aria-selected={i === activeSheet} onClick={() => setActiveSheet(i)} className={cn("rounded-md px-3 py-1.5 text-xs font-medium", i === activeSheet ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100")}>
                    {s.name}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="overflow-auto">
              <table className="min-w-full border-collapse text-xs">
                <tbody>
                  {current.rows.map((row, r) => (
                    <tr key={r} className={r === 0 ? "bg-slate-100 font-semibold" : "odd:bg-white even:bg-slate-50"}>
                      <td className="sticky left-0 border border-slate-200 bg-slate-100 px-2 py-1 text-right text-[10px] text-slate-400">{r + 1}</td>
                      {row.map((cell, c) => (
                        <td key={c} className="whitespace-nowrap border border-slate-200 px-2 py-1">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {current.truncated ? <p className="border-t border-slate-200 p-2 text-xs text-slate-500">Showing the first {current.rows.length} of {current.totalRows} rows.</p> : null}
          </div>
        ) : null}

        {/* On-screen watermark (the file itself is also stamped). */}
        {meta && phase === "ready" ? (
          <div aria-hidden className="pointer-events-none fixed inset-0 z-10 overflow-hidden" style={{ top: 64 }}>
            <div className="absolute -inset-1/2 flex rotate-[-24deg] flex-wrap content-start gap-x-16 gap-y-20 opacity-[0.10]">
              {Array.from({ length: 80 }).map((_, i) => (
                <span key={i} className="whitespace-nowrap text-sm font-bold text-slate-900 dark:text-white" style={{ textShadow: "0 0 1px #fff" }}>
                  {meta.watermark}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {paused && phase === "ready" ? (
          <button
            type="button"
            onClick={() => setPaused(false)}
            className="fixed inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-slate-950/90 text-white backdrop-blur-xl"
          >
            <EyeOff className="h-9 w-9 text-slate-300" aria-hidden />
            <span className="text-sm font-medium">Viewer paused while the window is not in focus</span>
            <span className="text-xs text-slate-400">Click to continue reading</span>
          </button>
        ) : null}
      </div>

      <p className="border-t border-white/10 bg-slate-900 px-4 py-2 text-center text-[11px] text-slate-400">
        Confidential. Every view is logged with your name, the time and your device. Screenshots or photos cannot be blocked by a browser, but carry your watermark.
      </p>
    </div>
  );
}
