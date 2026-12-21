"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, IdCard, Loader2, Search, Table2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { fileNameFrom, saveBlob } from "@/lib/api-client";

type SectionOption = {
  id: number;
  name: string;
  departmentId: number | null;
  departmentName: string | null;
  isActive: boolean;
  employeeCount: number;
  activeEmployeeCount: number;
};

export function SectionIdCardExportButton({
  size = "sm",
  variant = "outline",
  label = "Download ID Card Details",
  preselectedSectionId,
  className,
}: {
  size?: "sm" | "md" | "lg";
  variant?: "primary" | "outline" | "secondary" | "ghost";
  label?: string;
  preselectedSectionId?: number | null;
  className?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        size={size}
        variant={variant}
        onClick={() => setOpen(true)}
        className={className}
      >
        <IdCard className="h-4 w-4" />
        <span>{label}</span>
      </Button>
      <SectionIdCardExportDialog
        open={open}
        onOpenChange={setOpen}
        preselectedSectionId={preselectedSectionId ?? null}
      />
    </>
  );
}

export function SectionIdCardExportDialog({
  open,
  onOpenChange,
  preselectedSectionId = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preselectedSectionId?: number | null;
}) {
  const [sections, setSections] = useState<SectionOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(preselectedSectionId);
  const [downloading, setDownloading] = useState<"xlsx" | "csv" | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedId(preselectedSectionId ?? null);
    setFilter("");
    setDownloadError(null);
    setLoadError(null);
    setLoading(true);
    const ctrl = new AbortController();
    fetch("/api/id-cards/sections", {
      signal: ctrl.signal,
      headers: { "x-requested-with": "bsc-hrms" },
      cache: "no-store",
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body?.error ?? "Could not load sections");
        return body as { sections?: SectionOption[] };
      })
      .then((data) => {
        if (!ctrl.signal.aborted) {
          setSections(Array.isArray(data.sections) ? data.sections : []);
        }
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) {
          setLoadError(err instanceof Error ? err.message : "Failed to load sections");
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [open, preselectedSectionId]);

  const filteredSections = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return sections;
    return sections.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.departmentName ?? "").toLowerCase().includes(q),
    );
  }, [sections, filter]);

  const selectedSection = sections.find((s) => s.id === selectedId) ?? null;

  async function handleDownload(format: "xlsx" | "csv") {
    if (!selectedSection) {
      setDownloadError("Please select a section first.");
      return;
    }
    if (selectedSection.employeeCount === 0) {
      setDownloadError(`No employees are available in section "${selectedSection.name}".`);
      return;
    }
    setDownloadError(null);
    setDownloading(format);
    try {
      const url = `/api/id-cards/section-export?sectionId=${selectedSection.id}&format=${format}`;
      const res = await fetch(url, {
        headers: { "x-requested-with": "bsc-hrms" },
        cache: "no-store",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const fallback = `BSC_ID_Card_Details_${selectedSection.name.replace(/[^a-zA-Z0-9]+/g, "_")}.${format}`;
      saveBlob(blob, fileNameFrom(res, fallback));
      toast.success(`Downloaded ${selectedSection.name} ID Card Details (${format.toUpperCase()})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Export failed";
      setDownloadError(msg);
      toast.error(msg);
    } finally {
      setDownloading(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Download ID Card Details by Section"
        description="Select a configured section from Master Data to export ID card details, photos, and unique employee QR codes in Excel or CSV."
        className="max-w-lg"
      >
        <div className="space-y-4">
          {/* Search filter */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Search section or department..."
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="pl-9"
              aria-label="Search sections"
            />
          </div>

          {/* Section List */}
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading configured sections...
            </div>
          ) : loadError ? (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{loadError}</span>
            </div>
          ) : filteredSections.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">
              No matching sections found in Master Data.
            </div>
          ) : (
            <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1" role="radiogroup" aria-label="Select section">
              {filteredSections.map((sec) => {
                const active = sec.id === selectedId;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => {
                      setSelectedId(sec.id);
                      setDownloadError(null);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition",
                      active
                        ? "border-brand-600 bg-brand-50 ring-1 ring-brand-600"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50",
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{sec.name}</p>
                      <p className="truncate text-xs text-slate-500">
                        {sec.departmentName ? `${sec.departmentName}` : "All Departments"} ·{" "}
                        <span className={sec.employeeCount > 0 ? "font-medium text-emerald-700" : "text-amber-700"}>
                          {sec.employeeCount} employee(s)
                        </span>
                      </p>
                    </div>
                    {active ? <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-700" /> : null}
                  </button>
                );
              })}
            </div>
          )}

          {/* Validation feedback */}
          {selectedSection && selectedSection.employeeCount === 0 ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                No employees are currently assigned to <strong>{selectedSection.name}</strong>. Select another section to export.
              </span>
            </div>
          ) : null}

          {downloadError ? (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{downloadError}</span>
            </div>
          ) : null}

          {/* Format buttons */}
          <div className="border-t border-slate-100 pt-3">
            <p className="mb-2 text-xs text-slate-500">
              {selectedSection
                ? `Selected: ${selectedSection.name} (${selectedSection.employeeCount} record${selectedSection.employeeCount === 1 ? "" : "s"}). Uses each employee's single permanent QR code.`
                : "Select a section above to enable Excel and CSV download."}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                type="button"
                onClick={() => void handleDownload("xlsx")}
                disabled={!selectedSection || selectedSection.employeeCount === 0 || downloading !== null}
                loading={downloading === "xlsx"}
                className="w-full"
              >
                <FileSpreadsheet className="h-4 w-4" /> Download Excel (.xlsx)
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleDownload("csv")}
                disabled={!selectedSection || selectedSection.employeeCount === 0 || downloading !== null}
                loading={downloading === "csv"}
                className="w-full"
              >
                <Table2 className="h-4 w-4" /> Download CSV (.csv)
              </Button>
            </div>
          </div>
          <div className="flex items-center justify-end text-xs text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Download className="h-3.5 w-3.5" /> Excel includes embedded photos &amp; scannable QR PNGs
            </span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
