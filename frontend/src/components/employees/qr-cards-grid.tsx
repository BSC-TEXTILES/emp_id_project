"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, FileText, Printer, QrCode, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Card, EmptyState } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";

type Row = {
  id: number;
  employeeCode: string;
  fullName: string;
  photoPath: string | null;
  statusCode: string;
  department: { name: string } | null;
  designation: { name: string } | null;
  location: { name: string } | null;
  hasQr: boolean;
};

export function QrCardsGrid({
  rows,
  canManage,
  canExport,
  filters,
  total,
  page,
  pageSize,
  locations,
}: {
  rows: Row[];
  canManage: boolean;
  canExport: boolean;
  filters: Record<string, string>;
  total: number;
  page: number;
  pageSize: number;
  locations: { id: number; name: string }[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState(filters.q ?? "");
  const [creating, setCreating] = useState<number | null>(null);

  function apply(next: Record<string, string>) {
    const params = new URLSearchParams();
    const merged = { ...filters, ...next };
    for (const [key, value] of Object.entries(merged)) if (value) params.set(key, value);
    if (!("page" in next)) params.delete("page");
    router.push(`/dashboard/qr-cards?${params.toString()}`);
  }

  async function generate(id: number) {
    setCreating(id);
    const res = await fetch(`/api/employees/${id}/qr`, {
      method: "POST",
      headers: { "x-requested-with": "bsc-hrms" },
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setCreating(null);
    if (!res || !res.ok) {
      toast.error(data?.error ?? "Could not generate the QR code");
      return;
    }
    toast.success("QR code generated");
    router.refresh();
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap gap-2 p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            className="pl-9"
            placeholder="Search employee ID or name"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && apply({ q: search })}
          />
        </div>
        <Select className="w-48" value={filters.locationId ?? ""} onChange={(e) => apply({ locationId: e.target.value })}>
          <option value="">All locations</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>{l.name}</option>
          ))}
        </Select>
        <Button variant="outline" onClick={() => apply({ q: search })}>Search</Button>
        <span className="ml-auto self-center text-xs text-slate-500">{total} card(s)</span>
      </div>

      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={<QrCode className="h-10 w-10" />} title="No employees found" description="Approve an employee registration to issue a QR identity card." />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => (
            <Card key={row.id} className="overflow-hidden">
              <div className="flex items-center gap-3 bg-gradient-to-r from-brand-900 to-brand-700 px-4 py-3 text-white">
                {row.photoPath ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/employees/${row.id}/photo`} alt={row.fullName} className="h-12 w-10 rounded border border-white/30 object-cover" />
                ) : (
                  <div className="flex h-12 w-10 items-center justify-center rounded border border-white/30 bg-white/10 text-[10px]">NA</div>
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{row.fullName}</p>
                  <p className="font-mono text-[11px] text-brand-200">{row.employeeCode}</p>
                </div>
                <div className="ml-auto">
                  <StatusBadge status={row.statusCode} />
                </div>
              </div>
              <div className="flex gap-3 p-4">
                <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white">
                  {row.hasQr ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/employees/${row.id}/qr`} alt={`QR ${row.employeeCode}`} className="h-20 w-20" />
                  ) : (
                    <QrCode className="h-8 w-8 text-slate-300" />
                  )}
                </div>
                <div className="min-w-0 flex-1 text-xs text-slate-600">
                  <p className="truncate">{row.designation?.name ?? "—"}</p>
                  <p className="truncate">{row.department?.name ?? "—"}</p>
                  <p className="truncate">{row.location?.name ?? "—"}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {row.hasQr ? (
                      <>
                        <a
                          href={`/api/employees/${row.id}/qr?download=1`}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-1.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Download className="h-3 w-3" /> PNG
                        </a>
                        {canExport ? (
                          <a
                            href={`/api/exports?report=id-card&format=pdf&employeeId=${row.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-1.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <FileText className="h-3 w-3" /> PDF
                          </a>
                        ) : null}
                        <Link
                          href={`/dashboard/employees/${row.id}/card`}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-1.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Printer className="h-3 w-3" /> Print
                        </Link>
                      </>
                    ) : canManage ? (
                      <Button size="sm" variant="secondary" loading={creating === row.id} onClick={() => generate(row.id)}>
                        <QrCode className="h-3.5 w-3.5" /> Generate QR
                      </Button>
                    ) : (
                      <span className="text-xs text-slate-500">No QR issued</span>
                    )}
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {totalPages > 1 ? (
        <div className="flex items-center justify-between text-sm">
          <span className="text-slate-500">Page {page} of {totalPages}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => apply({ page: String(page - 1) })}>Previous</Button>
            <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => apply({ page: String(page + 1) })}>Next</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
