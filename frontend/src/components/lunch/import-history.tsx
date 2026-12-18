"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download, Eye, FileSpreadsheet, Upload } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@bsc/backend/lib/utils";
import { ImportReview, type ImportDetail } from "./import-wizard";
import { ErrorBanner, PageHeader, Pagination, StateBadge, TableSkeleton, buildQuery, dateTime, download, money, selectClass, useLunchData, useLunchMeta } from "./shared";

type ImportItem = ImportDetail["import"] & {
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  newRows: number;
  existingRows: number;
};

type ListResponse = { total: number; page: number; pageSize: number; imports: ImportItem[] };

const STATUS: Record<string, { label: string; colour: "green" | "blue" | "grey" | "red" }> = {
  PREVIEWED: { label: "Awaiting confirmation", colour: "blue" },
  COMMITTED: { label: "Imported", colour: "green" },
  DISCARDED: { label: "Discarded", colour: "grey" },
  FAILED: { label: "Failed", colour: "red" },
};

export function ImportHistory() {
  const { data: meta } = useLunchMeta();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => setPage(1), [q, status]);

  const { data, error, loading, reload } = useLunchData<ListResponse>(`/api/lunch/imports${buildQuery({ page, pageSize: 20, status, q })}`);
  const perms = meta?.permissions;

  async function get(url: string, key: string) {
    setBusy(key);
    try {
      await download(url);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Excel import history"
        subtitle="Every lunch amount sheet uploaded, who uploaded it and what was saved"
        actions={
          perms?.import ? (
            <Link href="/dashboard/lunch-amount/import" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-700 px-3 text-sm font-medium text-white hover:bg-brand-800">
              <Upload className="h-4 w-4" /> Upload a sheet
            </Link>
          ) : null
        }
      />
      <div className="card flex flex-wrap items-center gap-2 px-4 py-3">
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search file name or import code" aria-label="Search imports" className={cn(selectClass, "w-full sm:w-72")} />
        <select aria-label="Import status" className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
      </div>
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      <div className="card overflow-hidden">
        {loading && !data ? (
          <TableSkeleton rows={6} cols={8} />
        ) : !data?.imports.length ? (
          <div className="px-6 py-14 text-center">
            <FileSpreadsheet className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-900">No imports {q || status ? "match these filters" : "yet"}</p>
            <p className="mt-1 text-sm text-slate-500">Uploaded lunch amount sheets appear here with their results.</p>
          </div>
        ) : (
          <div className={cn("overflow-x-auto", loading && "opacity-60")}>
            <table className="w-full min-w-[1100px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">File</th>
                  <th className="px-3 py-2.5 font-semibold">Uploaded</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Rows</th>
                  <th className="px-3 py-2.5 text-right font-semibold" title="Valid / invalid / duplicate rows at review">
                    Valid · Invalid · Dup.
                  </th>
                  <th className="px-3 py-2.5 text-right font-semibold" title="Records added / updated / skipped when confirmed">
                    Added · Updated · Skipped
                  </th>
                  <th className="px-3 py-2.5 text-right font-semibold">Sheet amount</th>
                  <th className="px-3 py-2.5 text-right font-semibold">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.imports.map((i) => {
                  const s = STATUS[i.status] ?? { label: i.status, colour: "grey" as const };
                  return (
                    <tr key={i.id} className="hover:bg-slate-50/60">
                      <td className="px-3 py-2">
                        <span className="block max-w-[18rem] truncate font-medium text-slate-900" title={i.fileName}>
                          {i.fileName}
                        </span>
                        <span className="block text-xs text-slate-500">
                          {i.importCode} · {i.fileFormat}
                          {i.sheetName ? ` · ${i.sheetName}` : ""}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                        {dateTime(i.uploadedAt)}
                        <span className="block text-xs text-slate-500">{i.uploadedByName ?? "—"}</span>
                      </td>
                      <td className="px-3 py-2">
                        <StateBadge state={i.status} colour={s.colour} label={s.label} />
                        {i.committedAt ? <span className="mt-0.5 block text-xs text-slate-500">{dateTime(i.committedAt)}</span> : null}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{i.totalRows}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        <span className="text-emerald-700">{i.validRows}</span> · <span className="text-red-700">{i.invalidRows}</span> · <span className="text-amber-700">{i.duplicateRows}</span>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{i.status === "COMMITTED" ? `${i.insertedRows} · ${i.updatedRows} · ${i.skippedRows}` : "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(i.totalAmount)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <Link
                          href={i.status === "PREVIEWED" && perms?.import ? `/dashboard/lunch-amount/import?id=${i.id}` : `/dashboard/lunch-amount/import/history/${i.id}`}
                          className="inline-flex rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          title={i.status === "PREVIEWED" ? "Continue reviewing" : "View rows and results"}
                          aria-label={`View import ${i.importCode}`}
                        >
                          <Eye className="h-4 w-4" />
                        </Link>
                        {i.hasFile && perms?.import ? (
                          <button
                            type="button"
                            disabled={busy === `f${i.id}`}
                            onClick={() => get(`/api/lunch/imports/${i.id}?file=1`, `f${i.id}`)}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
                            title="Download the original file"
                            aria-label={`Download original file of ${i.importCode}`}
                          >
                            <Download className="h-4 w-4" />
                          </button>
                        ) : null}
                        {(perms?.import || perms?.export) && i.invalidRows + i.duplicateRows > 0 ? (
                          <button
                            type="button"
                            disabled={busy === `e${i.id}`}
                            onClick={() => get(`/api/lunch/imports/${i.id}?errors=1`, `e${i.id}`)}
                            className="rounded-md px-1.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                            title="Download the error report"
                          >
                            Errors
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > data.pageSize ? (
          <div className="border-t border-slate-100 px-3 py-2">
            <Pagination page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function ImportHistoryDetail({ id }: { id: number }) {
  const { data, error, loading, reload } = useLunchData<ImportDetail>(`/api/lunch/imports/${id}`);
  return (
    <div className="space-y-5">
      <PageHeader
        title={data ? `Import ${data.import.importCode}` : "Import"}
        subtitle="Rows, validation results and what was saved"
        actions={
          <Link href="/dashboard/lunch-amount/import/history" className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Back to history
          </Link>
        }
      />
      {error ? <ErrorBanner message={error} onRetry={reload} /> : null}
      {loading && !data ? <TableSkeleton rows={6} cols={6} /> : data ? <ImportReview key={data.import.id} initial={data} /> : null}
    </div>
  );
}
