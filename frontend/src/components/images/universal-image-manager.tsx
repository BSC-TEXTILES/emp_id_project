"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  Download,
  Eye,
  History,
  ImagePlus,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
  UploadCloud,
  X,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";

export interface UniversalImageItem {
  id: number;
  imageCode: string;
  moduleName: string;
  recordId: string;
  versionGroupId: string;
  version: number;
  isCurrent: boolean;
  title: string | null;
  altText: string | null;
  originalFileName: string;
  format: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  fileSize: number;
  isAnimated: boolean;
  createdAt: string;
  updatedAt: string;
  originalUrl: string;
  thumbnailUrl: string;
  webpUrl: string;
  downloadUrl: string;
}

interface PendingUpload {
  localId: string;
  file: File;
  previewUrl: string;
  status: "ready" | "uploading" | "done" | "error";
  error?: string;
}

const ACCEPT_ATTR =
  ".jpg,.jpeg,.png,.apng,.bmp,.webp,.avif,.heic,.heif,.gif,.tiff,.tif,.svg,.ico,.dng,.cr2,.cr3,.nef,.arw,.raf,.orf,.rw2,image/*";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function UniversalImageManager({
  moduleName,
  recordId,
  canEdit = true,
  title = "Universal Image Gallery",
  subtitle = "Supports JPG, PNG, BMP, WEBP, AVIF, HEIC/HEIF, GIF, APNG, TIFF, sanitized SVG, ICO & Camera RAW (DNG/CR2/CR3/NEF/ARW/RAF).",
}: {
  moduleName: string;
  recordId: string;
  canEdit?: boolean;
  title?: string;
  subtitle?: string;
}) {
  const [images, setImages] = useState<UniversalImageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [uploadingAll, setUploadingAll] = useState(false);
  const [previewItem, setPreviewItem] = useState<UniversalImageItem | null>(null);
  const [historyItems, setHistoryItems] = useState<UniversalImageItem[] | null>(null);
  const [replaceTargetId, setReplaceTargetId] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  const fetchImages = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/images?moduleName=${encodeURIComponent(moduleName)}&recordId=${encodeURIComponent(recordId)}`,
        { cache: "no-store" },
      );
      if (!res.ok) throw new Error("Failed to load images");
      const data = (await res.json()) as { images?: UniversalImageItem[] };
      setImages(data.images ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load images");
    } finally {
      setLoading(false);
    }
  }, [moduleName, recordId]);

  useEffect(() => {
    void fetchImages();
  }, [fetchImages]);

  useEffect(() => {
    return () => {
      pending.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
  }, [pending]);

  function addFilesToQueue(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const next: PendingUpload[] = Array.from(fileList).map((file) => ({
      localId: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`,
      file,
      previewUrl: URL.createObjectURL(file),
      status: "ready",
    }));
    setPending((prev) => [...prev, ...next]);
  }

  function removePending(localId: string) {
    setPending((prev) => {
      const target = prev.find((p) => p.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.localId !== localId);
    });
  }

  async function uploadSinglePending(item: PendingUpload) {
    setPending((prev) =>
      prev.map((p) => (p.localId === item.localId ? { ...p, status: "uploading", error: undefined } : p)),
    );
    const fd = new FormData();
    fd.append("moduleName", moduleName);
    fd.append("recordId", recordId);
    fd.append("files", item.file);

    try {
      const res = await fetch("/api/images", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        images?: UniversalImageItem[];
      };
      if (!res.ok) {
        throw new Error(data.error || `Upload failed (${res.status})`);
      }
      if (data.images && data.images.length > 0) {
        setImages((prev) => [...data.images!, ...prev]);
      }
      setPending((prev) => {
        URL.revokeObjectURL(item.previewUrl);
        return prev.filter((p) => p.localId !== item.localId);
      });
      toast.success(`Uploaded ${item.file.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Upload failed";
      setPending((prev) =>
        prev.map((p) => (p.localId === item.localId ? { ...p, status: "error", error: msg } : p)),
      );
      toast.error(`${item.file.name}: ${msg}`);
    }
  }

  async function uploadAllPending() {
    const queue = pending.filter((p) => p.status === "ready" || p.status === "error");
    if (queue.length === 0) return;
    setUploadingAll(true);
    try {
      for (const item of queue) {
        await uploadSinglePending(item);
      }
    } finally {
      setUploadingAll(false);
    }
  }

  async function handleReplaceFile(file: File | undefined) {
    if (!file || !replaceTargetId) return;
    const targetId = replaceTargetId;
    setReplaceTargetId(null);

    const fd = new FormData();
    fd.append("moduleName", moduleName);
    fd.append("recordId", recordId);
    fd.append("replaceImageId", String(targetId));
    fd.append("files", file);

    try {
      const res = await fetch("/api/images", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        images?: UniversalImageItem[];
      };
      if (!res.ok) throw new Error(data.error || "Replacement failed");
      if (data.images?.[0]) {
        const updated = data.images[0];
        setImages((prev) =>
          prev.map((img) => (img.id === targetId || img.versionGroupId === updated.versionGroupId ? updated : img)),
        );
      } else {
        await fetchImages();
      }
      toast.success("Image updated immediately (new version saved)");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Replacement failed");
    }
  }

  async function openHistory(versionGroupId: string) {
    try {
      const res = await fetch(`/api/images?versionGroupId=${encodeURIComponent(versionGroupId)}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Failed to load version history");
      const data = (await res.json()) as { images?: UniversalImageItem[] };
      setHistoryItems(data.images ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load history");
    }
  }

  async function restoreVersion(versionId: number) {
    try {
      const res = await fetch("/api/images", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restoreVersionId: versionId }),
      });
      if (!res.ok) throw new Error("Failed to restore version");
      setHistoryItems(null);
      await fetchImages();
      toast.success("Restored selected image version");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not restore version");
    }
  }

  async function deleteImage(id: number) {
    if (!confirm("Remove this image from the gallery?")) return;
    try {
      const res = await fetch(`/api/images?id=${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete image");
      setImages((prev) => prev.filter((img) => img.id !== id));
      toast.success("Image removed");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void fetchImages()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {canEdit && (
            <Button size="sm" onClick={() => fileInputRef.current?.click()}>
              <ImagePlus className="h-3.5 w-3.5 mr-1.5" />
              Select Images
            </Button>
          )}
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTR}
        className="hidden"
        onChange={(e) => {
          addFilesToQueue(e.target.files);
          e.target.value = "";
        }}
      />

      <input
        ref={replaceInputRef}
        type="file"
        accept={ACCEPT_ATTR}
        className="hidden"
        onChange={(e) => {
          void handleReplaceFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {canEdit && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            addFilesToQueue(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`cursor-pointer rounded-xl border-2 border-dashed p-6 text-center transition ${
            dragOver
              ? "border-brand-600 bg-brand-50/70"
              : "border-slate-300 bg-slate-50/60 hover:border-brand-400 hover:bg-slate-50"
          }`}
        >
          <UploadCloud className="mx-auto h-8 w-8 text-brand-600 mb-2" />
          <p className="text-sm font-medium text-slate-800">
            Drag & drop images here, or click to browse from device / camera
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Multi-image upload supported • Up to 50 MB per image • Aspect ratio & animations preserved
          </p>
        </div>
      )}

      {pending.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-800">
              Ready to Upload ({pending.length})
            </span>
            <Button size="sm" onClick={() => void uploadAllPending()} disabled={uploadingAll}>
              {uploadingAll ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  Uploading...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                  Upload All
                </>
              )}
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pending.map((item) => (
              <div
                key={item.localId}
                className="flex items-center gap-3 rounded-lg border border-slate-200 p-2.5 bg-slate-50/50"
              >
                <img
                  src={item.previewUrl}
                  alt={item.file.name}
                  className="h-14 w-14 rounded-md object-cover bg-slate-200 shrink-0"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = "none";
                  }}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-slate-800">{item.file.name}</p>
                  <p className="text-[11px] text-slate-500">{formatBytes(item.file.size)}</p>
                  {item.status === "uploading" && (
                    <p className="text-[11px] text-brand-600 flex items-center gap-1 mt-0.5">
                      <Loader2 className="h-3 w-3 animate-spin" /> Processing...
                    </p>
                  )}
                  {item.status === "error" && (
                    <div className="mt-1 flex items-center gap-2">
                      <span className="text-[11px] text-rose-600 flex items-center gap-1 truncate">
                        <AlertCircle className="h-3 w-3 shrink-0" /> {item.error}
                      </span>
                      <button
                        type="button"
                        onClick={() => void uploadSinglePending(item)}
                        className="text-[11px] font-semibold text-brand-700 hover:underline shrink-0"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>
                {item.status !== "uploading" && (
                  <button
                    type="button"
                    onClick={() => removePending(item.localId)}
                    className="text-slate-400 hover:text-slate-700 p-1"
                    title="Remove"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-10 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Loading images...
        </div>
      ) : images.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 py-10 text-center text-sm text-slate-500">
          No images uploaded in this gallery yet.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {images.map((img) => (
            <div
              key={`${img.id}-${img.version}`}
              className="group overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:shadow-raised flex flex-col"
            >
              <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden flex items-center justify-center">
                <img
                  src={img.isAnimated ? img.webpUrl : img.thumbnailUrl}
                  alt={img.altText || img.originalFileName}
                  loading="lazy"
                  className="max-h-full max-w-full object-contain transition duration-300 group-hover:scale-[1.02]"
                />
                <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                  <span className="rounded bg-slate-900/75 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">
                    {img.format}
                  </span>
                  {img.isAnimated && (
                    <span className="rounded bg-indigo-600/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      ANIMATED
                    </span>
                  )}
                  <span className="rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 shadow-sm">
                    v{img.version}
                  </span>
                </div>
              </div>

              <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                <div>
                  <p className="truncate text-xs font-semibold text-slate-900" title={img.originalFileName}>
                    {img.title || img.originalFileName}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {img.width && img.height ? `${img.width}×${img.height} • ` : ""}
                    {formatBytes(img.fileSize)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1 pt-2 border-t border-slate-100">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => setPreviewItem(img)}
                    title="Preview"
                  >
                    <Eye className="h-3.5 w-3.5 mr-1" /> View
                  </Button>
                  <a
                    href={img.downloadUrl}
                    download={img.originalFileName}
                    className="inline-flex items-center h-7 px-2 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100"
                    title="Download Original"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </a>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => void openHistory(img.versionGroupId)}
                    title="Version History"
                  >
                    <History className="h-3.5 w-3.5" />
                  </Button>
                  {canEdit && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs text-brand-700"
                        onClick={() => {
                          setReplaceTargetId(img.id);
                          replaceInputRef.current?.click();
                        }}
                        title="Replace Image"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs text-rose-600 ml-auto"
                        onClick={() => void deleteImage(img.id)}
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Lightbox Preview */}
      <Dialog open={Boolean(previewItem)} onOpenChange={(open) => !open && setPreviewItem(null)}>
        <DialogContent className="max-w-4xl p-4">
          {previewItem && (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    {previewItem.title || previewItem.originalFileName}
                  </h4>
                  <p className="text-xs text-slate-500">
                    {previewItem.format.toUpperCase()} • {formatBytes(previewItem.fileSize)}
                    {previewItem.width && previewItem.height
                      ? ` • ${previewItem.width}×${previewItem.height}`
                      : ""}
                    {` • Version ${previewItem.version}`}
                  </p>
                </div>
                <a
                  href={previewItem.downloadUrl}
                  download={previewItem.originalFileName}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-800"
                >
                  <Download className="h-3.5 w-3.5" /> Download Original
                </a>
              </div>
              <div className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-lg bg-slate-950/5 p-2">
                <img
                  src={previewItem.format === "svg" ? previewItem.originalUrl : previewItem.webpUrl}
                  alt={previewItem.altText || previewItem.originalFileName}
                  className="max-h-[65vh] w-auto object-contain"
                />
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Version History Modal */}
      <Dialog open={Boolean(historyItems)} onOpenChange={(open) => !open && setHistoryItems(null)}>
        <DialogContent className="max-w-xl p-5">
          <h4 className="text-base font-semibold text-slate-900 mb-3">Image Version History</h4>
          <div className="space-y-2.5 max-h-[60vh] overflow-y-auto">
            {(historyItems ?? []).map((v) => (
              <div
                key={v.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-2.5"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={v.thumbnailUrl}
                    alt={v.originalFileName}
                    className="h-12 w-12 rounded object-contain bg-slate-100 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">
                      Version {v.version} {v.isCurrent ? "(Current)" : ""}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {v.originalFileName} • {formatBytes(v.fileSize)}
                    </p>
                  </div>
                </div>
                {!v.isCurrent && canEdit && (
                  <Button size="sm" variant="outline" onClick={() => void restoreVersion(v.id)}>
                    <RotateCcw className="h-3.5 w-3.5 mr-1" /> Restore
                  </Button>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
