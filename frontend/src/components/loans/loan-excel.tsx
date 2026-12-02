"use client";
import Link from "next/link";
import { useMemo, useState } from "react";

type Result = {
  row: number;
  valid: boolean;
  saved: boolean;
  employeeCode?: string;
  employeeName?: string;
  loanReference?: string;
  amount?: number;
  message?: string;
  error?: string;
};

/** November year of the Nov→Oct recovery cycle that contains today (India time). */
function currentCycle(): number {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" })
    .format(new Date())
    .split("-")
    .map(Number);
  return m >= 11 ? y : y - 1;
}
const yy = (y: number) => String(y % 100).padStart(2, "0");

export function LoanExcel({ permissions, query, onSaved }: { permissions: string[]; query: string; onSaved: () => void }) {
  const now = useMemo(currentCycle, []);
  const [cycle, setCycle] = useState(now);
  const [file, setFile] = useState<File | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [previewed, setPreviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState("");

  async function upload(commit: boolean) {
    if (!file) return;
    setBusy(true);
    setError("");
    setSummary("");
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("commit", String(commit));
      form.set("cycle", String(cycle));
      const r = await fetch("/api/loans/excel", { method: "POST", headers: { "x-requested-with": "bsc-hrms" }, body: form });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "Import failed");
      setResults(d.results);
      const label = d.cycle ? ` (Nov-${yy(d.cycle)} to Oct-${yy(d.cycle + 1)})` : "";
      setSummary(
        commit
          ? `Saved ${d.validRows} of ${d.totalRows} rows${label}.`
          : `${d.validRows} valid, ${d.invalidRows} with errors${label}.`,
      );
      setPreviewed(!commit && d.results.length > 0 && d.results.every((row: Result) => row.valid));
      if (commit) onSaved();
    } catch (e) {
      setError((e as Error).message);
      setPreviewed(false);
    } finally {
      setBusy(false);
    }
  }

  function downloadResults() {
    const data = JSON.stringify(results, null, 2);
    const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "loan-import-results.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  const cycles = [now - 2, now - 1, now, now + 1];
  const exportQuery = [query, `cycle=${cycle}`].filter(Boolean).join("&");

  return (
    <details className="card p-4">
      <summary className="flex cursor-pointer items-center justify-between gap-3 font-semibold">
        <span>Excel Import &amp; Export Centre</span>
        <Link
          href="/dashboard/loans/import"
          className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
        >
          Open Full Import &amp; Export Centre →
        </Link>
      </summary>
      {permissions.includes("loans.export") && (
      <div className="my-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <p className="text-xs font-semibold text-slate-700">Download Excel templates</p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {[
            { key: "applications", label: "New Loan Applications" },
            { key: "recovery", label: "Monthly EMI Recovery" },
            { key: "disbursement", label: "Bulk Loan Disbursement" },
            { key: "update", label: "Loan Data Update" },
            { key: "register", label: "Employee Loan Register" },
            { key: "1", label: "EMI Register (Nov→Oct)" },
          ].map((template) => (
            <a
              key={template.key}
              className="text-brand-700 underline"
              href={`/api/loans/excel?template=${template.key}${template.key === "1" ? `&cycle=${cycle}` : ""}`}
            >
              {template.label}
            </a>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-slate-500">
          Every template carries an example row (demonstration data only) and an instructions sheet. Import validation never
          creates a loan for an unknown employee.
        </p>
      </div>
      )}
      <div className="my-4 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm">
          Recovery year
          <select
            className="rounded border px-2 py-1"
            value={cycle}
            disabled={busy}
            onChange={(e) => {
              setCycle(Number(e.target.value));
              setResults([]);
              setPreviewed(false);
            }}
          >
            {cycles.map((c) => (
              <option key={c} value={c}>
                Nov-{yy(c)} to Oct-{yy(c + 1)}
              </option>
            ))}
          </select>
        </label>
        {permissions.includes("loans.export") && (
          <>
            <a className="text-brand-700 underline" href={`/api/loans/excel?template=1&cycle=${cycle}`}>
              Download blank EMI register
            </a>
            <a className="text-brand-700 underline" href={`/api/loans/excel?${exportQuery}`}>
              Export EMI register and repayment history
            </a>
          </>
        )}
      </div>
      {permissions.includes("loans.repay") && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Columns: MONTH (loan month, e.g. Feb-26), EMP NO, NAME, LOAN AMT, EMI AMT, then the amount deducted in each month
            NOV … OCT. DEDUCTION and BALANCE are calculated. EMP NO and NAME must match the employee record. A row without a
            matching loan creates a new disbursed loan; deductions already recorded are recognised, so the same sheet can be
            re-imported each month. All rows must pass preview before confirmation.
          </p>
          <input
            aria-label="EMI register workbook"
            type="file"
            accept=".xlsx"
            disabled={busy}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setResults([]);
              setPreviewed(false);
              setSummary("");
            }}
          />
          <div className="flex gap-3">
            <button type="button" className="rounded border px-3 py-2" disabled={!file || busy} onClick={() => void upload(false)}>
              Validate and preview
            </button>
            <button
              type="button"
              className="rounded bg-brand-700 px-3 py-2 text-white disabled:opacity-50"
              disabled={!previewed || busy}
              onClick={() => {
                if (window.confirm("Record these loans and deductions? Existing history will be retained.")) void upload(true);
              }}
            >
              Confirm import
            </button>
          </div>
          {busy && <p>Processing workbook…</p>}
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          {summary && <p className="text-sm font-medium">{summary}</p>}
          {results.length > 0 && (
            <>
              <button className="text-brand-700 underline" onClick={downloadResults}>
                Download row results
              </button>
              <div className="max-h-96 overflow-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr>
                      {["Row", "Emp No", "Name", "New deductions ₹", "Result"].map((h) => (
                        <th className="p-2" key={h}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((r) => (
                      <tr key={r.row} className="border-t">
                        <td className="p-2">{r.row}</td>
                        <td className="p-2">{r.employeeCode}</td>
                        <td className="p-2">{r.employeeName}</td>
                        <td className="p-2">{r.amount?.toLocaleString("en-IN")}</td>
                        <td className={"p-2 " + (r.valid ? "text-emerald-700" : "text-red-700")}>
                          {r.valid ? `${r.saved ? "Saved" : "Valid"}${r.message ? ` — ${r.message}` : ""}` : r.error}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </details>
  );
}
