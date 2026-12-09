"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera, ImagePlus, Loader2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { initials } from "@/lib/format";

export function PhotoUploadDialog({
  employeeId,
  employeeName,
  currentPhotoPath,
  canEdit = true,
  trigger = "icon",
}: {
  employeeId: number;
  employeeName: string;
  currentPhotoPath: string | null;
  canEdit?: boolean;
  trigger?: "button" | "icon";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    if (!selected) return;

    const allowedMimes = [
      "image/jpeg",
      "image/png",
      "image/apng",
      "image/webp",
      "image/avif",
      "image/heic",
      "image/heif",
      "image/gif",
      "image/bmp",
      "image/tiff",
    ];
    if (selected.type && !allowedMimes.includes(selected.type)) {
      toast.error("Please select a valid image file (JPG, PNG, WEBP, AVIF, HEIC, GIF, BMP, TIFF).");
      return;
    }
    if (selected.size > 15 * 1024 * 1024) {
      toast.error("Photograph must be less than 15 MB.");
      return;
    }

    if (preview) URL.revokeObjectURL(preview);
    setFile(selected);
    setPreview(URL.createObjectURL(selected));
  }

  function handleCancel() {
    if (preview) URL.revokeObjectURL(preview);
    setFile(null);
    setPreview(null);
    setOpen(false);
  }

  async function handleUpload() {
    if (!file) {
      toast.error("Please choose a photograph first.");
      return;
    }

    setUploading(true);
    const formData = new FormData();
    formData.append("photo", file);

    try {
      const response = await fetch(`/api/employees/${employeeId}/photo`, {
        method: "POST",
        headers: {
          "x-requested-with": "bsc-hrms",
        },
        body: formData,
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        toast.error(data?.error ?? "Could not upload photograph.");
        return;
      }

      toast.success("Employee photograph updated successfully! It is now live across the system.");
      handleCancel();
      router.refresh();
    } catch {
      toast.error("Network error while uploading photograph.");
    } finally {
      setUploading(false);
    }
  }

  if (!canEdit) return null;

  return (
    <>
      {trigger === "icon" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-brand-700 text-white shadow-md hover:bg-brand-800 transition focus:outline-none focus:ring-2 focus:ring-brand-500"
          title="Update photograph"
          aria-label="Update photograph"
        >
          <Camera className="h-4 w-4" />
        </button>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1.5"
        >
          <Camera className="h-3.5 w-3.5" /> Photo
        </Button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Update Employee Photograph"
          description={`Upload or replace the official photograph for ${employeeName}. The photo will be updated in the directory, profile, and on the employee ID card.`}
          className="max-w-md"
        >
          <div className="space-y-4">
            <div className="flex flex-col items-center justify-center p-4 rounded-xl border border-dashed border-slate-200 bg-slate-50">
              <div className="relative h-44 w-36 overflow-hidden rounded-xl border-2 border-brand-200 bg-white shadow-sm flex items-center justify-center">
                {preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={preview}
                    alt="New preview"
                    className="h-full w-full object-cover"
                  />
                ) : currentPhotoPath ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/employees/${employeeId}/photo?t=${Date.now()}`}
                    alt={employeeName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center text-slate-400">
                    <span className="text-2xl font-bold text-brand-700">{initials(employeeName)}</span>
                    <p className="mt-1 text-xs">No photograph</p>
                  </div>
                )}
              </div>

              {preview ? (
                <div className="mt-3 flex items-center gap-2">
                  <span className="text-xs font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    Preview: {file?.name} ({(file?.size ? file.size / 1024 : 0).toFixed(1)} KB)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (preview) URL.revokeObjectURL(preview);
                      setFile(null);
                      setPreview(null);
                    }}
                    className="text-slate-400 hover:text-red-600"
                    title="Remove selected preview"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <p className="mt-2 text-xs text-slate-500">
                  {currentPhotoPath ? "Current photograph shown above." : "No photo uploaded yet."}
                </p>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleFileChange}
            />

            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2"
              >
                <ImagePlus className="h-4 w-4" />
                {preview ? "Choose Different Image" : "Select New Photograph"}
              </Button>
            </div>

            <p className="text-center text-[11px] text-slate-400">
              Supported formats: JPEG, PNG, WebP · Maximum size: 5 MB · Recommended aspect ratio 3:4 portrait
            </p>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
              <Button type="button" variant="outline" onClick={handleCancel} disabled={uploading}>
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleUpload}
                loading={uploading}
                disabled={!file || uploading}
                className="inline-flex items-center gap-1.5"
              >
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                Save Photograph
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
