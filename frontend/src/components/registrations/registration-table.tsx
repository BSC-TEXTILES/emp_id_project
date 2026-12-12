"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { CheckCircle2, Eye, RefreshCcw, Search, ThumbsDown, Trash2, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DeleteConfirmDialog } from "@/components/ui/delete-confirm-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/card";
import { formatDate, formatDateTime } from "@bsc/backend/lib/format";
import { auditedFetch } from "@/lib/audit-client";
import { CorrectionForm } from "./correction-form";

type Row = {
  id: number;
  referenceNo: string;
  fullName: string;
  guardianRelation?: string | null;
  fatherName: string;
  mobile: string;
  createdAt: string;
  statusCode: string;
  department: { name: string } | null;
  location: { name: string } | null;
  designation: { name: string } | null;
};

type Detail = Row & {
  photoUrl: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  altMobile: string | null;
  email: string | null;
  bloodGroup: string | null;
  maritalStatus: string | null;
  currentAddress: string;
  permanentAddress: string | null;
  state: string | null;
  district: string | null;
  pincode: string | null;
  assignedFloor: string | null;
  joiningDate: string | null;
  highestQualification: string | null;
  educationDetails: string | null;
  previousCompany: string | null;
  previousExperience: string | null;
  totalExperience: string | null;
  skills: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyContactRelation: string | null;
  bankName: string | null;
  accountHolderName: string | null;
  accountNumberMasked: string | null;
  ifscCode: string | null;
  branch: string | null;
  aadhaarMasked: string | null;
  panMasked: string | null;
  requestedEmployeeCode: string | null;
  hrRemarks: string | null;
  approvedEmployeeId: number | null;
  reviewedBy: { name: string } | null;
  reviewedAt: string | null;
  employmentType: { name: string } | null;
  reportingManager: { name: string } | null;
  section: { name: string } | null;
  subsection: { name: string } | null;
  floor: { name: string } | null;
  presentCity: string | null;
  presentState: string | null;
  presentPincode: string | null;
  permanentCity: string | null;
  permanentState: string | null;
  permanentPincode: string | null;
  sameAsPermanent: boolean;
  status: { name: string };
};

export function RegistrationTable({
  rows,
  canReview,
  canDelete = false,
  locations,
  departments,
  filters,
  total,
  page,
  pageSize,
}: {
  rows: Row[];
  canReview: boolean;
  canDelete?: boolean;
  locations: { id: number; name: string }[];
  departments: { id: number; name: string }[];
  filters: Record<string, string>;
  total: number;
  page: number;
  pageSize: number;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [remarks, setRemarks] = useState("");
  const [employeeCode, setEmployeeCode] = useState("");
  const [acting, setActing] = useState<string | null>(null);
  const [search, setSearch] = useState(filters.q ?? "");
  const [dateError, setDateError] = useState("");

  useEffect(() => {
    if (selected == null) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    fetch(`/api/registrations/${selected}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Could not load registration");
        if (!cancelled) {
          setDetail(data);
          setRemarks(data.hrRemarks ?? "");
          setEmployeeCode(data.requestedEmployeeCode ?? "");
        }
      })
      .catch((e) => toast.error(e.message))
      .finally(() => !cancelled && setLoadingDetail(false));
    return () => {
      cancelled = true;
    };
  }, [selected]);

  function applyFilters(next: Record<string, string>) {
    const params = new URLSearchParams();
    const merged = { ...filters, ...next };
    for (const [key, value] of Object.entries(merged)) {
      if (value) params.set(key, value);
    }
    if (!("page" in next)) params.delete("page");
    router.push(`/dashboard/registrations?${params.toString()}`);
  }

  async function review(action: "APPROVE" | "REJECT" | "CORRECTION") {
    if (!detail) return;
    if (action !== "APPROVE" && remarks.trim().length < 3) {
      toast.error("Add a remark so the employee knows what to correct");
      return;
    }
    setActing(action);
    const res = await auditedFetch(
      `/api/registrations/${detail.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          remarks: remarks.trim() || undefined,
          employeeCode: employeeCode.trim() || undefined,
        }),
      },
      {
        sensitive: action !== "CORRECTION",
        purpose: `${action === "APPROVE" ? "approve" : "reject"} registration ${detail.referenceNo}`,
      },
    ).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setActing(null);
    if (!res || !res.ok) {
      toast.error(data?.error ?? "Could not update the registration");
      return;
    }
    toast.success(
      action === "APPROVE"
        ? "Registration approved. Employee ID and QR code generated."
        : action === "REJECT"
          ? "Registration rejected"
          : "Correction requested",
    );
    setSelected(null);
    router.refresh();
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              className="pl-9"
              placeholder="Name, mobile or reference"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && applyFilters({ q: search })}
            />
          </div>
          <Select value={filters.status ?? ""} onChange={(e) => applyFilters({ status: e.target.value })}>
            <option value="">All statuses</option>
            <option value="PENDING">Pending verification</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
            <option value="CORRECTION_REQUESTED">Correction requested</option>
          </Select>
          <Select value={filters.locationId ?? ""} onChange={(e) => applyFilters({ locationId: e.target.value })}>
            <option value="">All locations</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </Select>
          <Select value={filters.departmentId ?? ""} onChange={(e) => applyFilters({ departmentId: e.target.value })}>
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </Select>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <label className="field-label text-xs">From</label>
            <Input
              type="date"
              className="h-9 w-40"
              value={filters.from ?? ""}
              onChange={(e) => {
                if (filters.to && e.target.value > filters.to) {
                  setDateError("From date cannot be after the to date");
                  return;
                }
                setDateError("");
                applyFilters({ from: e.target.value });
              }}
            />
          </div>
          <div>
            <label className="field-label text-xs">To</label>
            <Input
              type="date"
              className="h-9 w-40"
              value={filters.to ?? ""}
              onChange={(e) => {
                if (filters.from && e.target.value < filters.from) {
                  setDateError("To date cannot be before the from date");
                  return;
                }
                setDateError("");
                applyFilters({ to: e.target.value });
              }}
            />
          </div>
          <Button size="sm" variant="secondary" onClick={() => applyFilters({ q: search })}>
            Apply filters
          </Button>
          <Button size="sm" variant="ghost" onClick={() => router.push("/dashboard/registrations")}>
            Reset
          </Button>
          <p className="ml-auto text-xs text-slate-500">{total} registration(s)</p>
        </div>
        {dateError ? <p className="mt-2 text-xs text-red-600">{dateError}</p> : null}
      </div>

        <DeleteConfirmDialog
          open={!!deleteTarget}
          onOpenChange={(open) => !open && setDeleteTarget(null)}
          recordType="Registration"
          recordName={deleteTarget?.fullName ?? ""}
          recordId={deleteTarget?.referenceNo ?? ""}
          endpoint={`/api/registrations/${deleteTarget?.id ?? 0}`}
          consequences={["The registration and its uploaded photo and documents are removed.", "If it was already approved, the employee record is not affected."]}
          onDeleted={() => {
            setDeleteTarget(null);
            router.refresh();
          }}
        />
      <div className="card overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState
            title="No registrations found"
            description="New employee self-registrations and HR submissions appear here for verification."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Mobile</th>
                  <th className="px-4 py-3">Department / Location</th>
                  <th className="px-4 py-3">Submitted</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="table-cell font-mono text-xs">{row.referenceNo}</td>
                    <td className="table-cell">
                      <p className="font-medium text-slate-900">{row.fullName}</p>
                      <p className="text-xs text-slate-500">
                        {row.guardianRelation === "HUSBAND" ? "W/O" : "S/O"} {row.fatherName}
                      </p>
                    </td>
                    <td className="table-cell">{row.mobile}</td>
                    <td className="table-cell">
                      <p>{row.department?.name ?? "—"}</p>
                      <p className="text-xs text-slate-500">{row.location?.name ?? "—"}</p>
                    </td>
                    <td className="table-cell">{formatDate(row.createdAt)}</td>
                    <td className="table-cell"><StatusBadge status={row.statusCode} /></td>
                    <td className="table-cell text-right">
                      <Button size="sm" variant="outline" onClick={() => setSelected(row.id)}>
                        <Eye className="h-3.5 w-3.5" /> Review
                      </Button>
                      {canDelete ? (
                        <Button size="sm" variant="ghost" className="ml-1" aria-label={`Delete registration ${row.referenceNo}`} onClick={() => setDeleteTarget(row)}>
                          <Trash2 className="h-3.5 w-3.5 text-red-600" />
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {totalPages > 1 ? (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm">
            <span className="text-slate-500">
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => applyFilters({ page: String(page - 1) })}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => applyFilters({ page: String(page + 1) })}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <Dialog open={selected != null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent title="Review registration" description={detail ? detail.fullName : "Loading registration..."} className="max-w-3xl">
          {loadingDetail || !detail ? (
            <div className="space-y-3">
              <div className="h-24 animate-pulse rounded-lg bg-slate-100" />
              <div className="h-40 animate-pulse rounded-lg bg-slate-100" />
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start gap-4">
                {detail.photoUrl ? (
                   
                  <img src={detail.photoUrl} alt={detail.fullName} className="h-24 w-20 rounded-lg border border-slate-200 object-cover" />
                ) : (
                  <div className="flex h-24 w-20 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-400">
                    No photo
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-slate-900">{detail.fullName}</h3>
                    <StatusBadge status={detail.statusCode} />
                  </div>
                  <p className="text-sm text-slate-500">
                    {detail.guardianRelation === "HUSBAND" ? "W/O" : "S/O"} {detail.fatherName}
                  </p>
                  <p className="mt-1 font-mono text-xs text-slate-500">
                    {detail.referenceNo}
                    <Link href={`/dashboard/lifecycle/r-${detail.id}`} className="ml-2 font-sans text-brand-700 hover:underline">
                      View lifecycle &amp; timeline
                    </Link>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Submitted {formatDateTime(detail.createdAt)}</p>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <ReviewSection
                  title="Personal"
                  items={[
                    ["Date of birth", detail.dateOfBirth ? formatDate(detail.dateOfBirth) : "—"],
                    ["Gender", detail.gender ?? "—"],
                    ["Mobile", detail.mobile],
                    ["Alternate mobile", detail.altMobile ?? "—"],
                    ["Email", detail.email ?? "—"],
                    ["Blood group", detail.bloodGroup ?? "—"],
                    ["Marital status", detail.maritalStatus ?? "—"],
                    ["Present address", detail.currentAddress],
                    ["Permanent address", detail.permanentAddress ?? "—"],
                  ]}
                />
                <ReviewSection
                  title="Employment"
                  items={[
                    ["Department", detail.department?.name ?? "—"],
                    ["Section", detail.section?.name ?? "—"],
                    ["Subsection", detail.subsection?.name ?? "—"],
                    ["Floor", detail.floor?.name ?? "—"],
                    ["Designation", detail.designation?.name ?? "—"],
                    ["Location", detail.location?.name ?? "—"],
                    ["Employment type", detail.employmentType?.name ?? "—"],
                    ["Reporting manager", detail.reportingManager?.name ?? "—"],
                    ["Joining date", detail.joiningDate ? formatDate(detail.joiningDate) : "—"],
                    ["Requested employee ID", detail.requestedEmployeeCode ?? "Auto-generate"],
                  ]}
                />
                <ReviewSection
                  title="Education & emergency contact"
                  items={[
                    ["Qualification", detail.highestQualification ?? "—"],
                    ["Experience", detail.totalExperience ?? "—"],
                    ["Previous company", detail.previousCompany ?? "—"],
                    ["Skills", detail.skills ?? "—"],
                    ["Emergency contact", detail.emergencyContactName ?? "—"],
                    ["Emergency phone", detail.emergencyContactPhone ?? "—"],
                    ["Relationship", detail.emergencyContactRelation ?? "—"],
                  ]}
                />
                <ReviewSection
                  title="Bank & identification (masked)"
                  items={[
                    ["Bank", detail.bankName ?? "—"],
                    ["Account holder", detail.accountHolderName ?? "—"],
                    ["Account number", detail.accountNumberMasked ?? "—"],
                    ["IFSC", detail.ifscCode ?? "—"],
                    ["Branch", detail.branch ?? "—"],
                    ["Aadhaar", detail.aadhaarMasked ?? "—"],
                    ["PAN", detail.panMasked ?? "—"],
                  ]}
                />
              </div>

              {detail.reviewedBy ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  Last reviewed by {detail.reviewedBy.name} on {formatDateTime(detail.reviewedAt)}
                  {detail.hrRemarks ? ` — "${detail.hrRemarks}"` : ""}
                </div>
              ) : null}

              {canReview && detail.statusCode === "CORRECTION_REQUESTED" ? (
                <CorrectionForm
                  detail={detail as unknown as Record<string, unknown> & { id: number }}
                  onDone={() => {
                    setSelected(null);
                    router.refresh();
                  }}
                />
              ) : null}

              {canReview ? (
                <div className="space-y-3 border-t border-slate-100 pt-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Employee ID" hint="Optional — enter an existing ID for migration, or leave blank to auto-generate.">
                      <Input value={employeeCode} onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())} placeholder="Auto-generate (BSC0001...)" disabled={detail.statusCode === "APPROVED"} />
                    </Field>
                    <Field label="HR remarks" hint="Required when rejecting or requesting corrections.">
                      <Textarea className="min-h-[60px]" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
                    </Field>
                  </div>
                  {detail.statusCode === "APPROVED" && detail.approvedEmployeeId ? (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                      <CheckCircle2 className="mr-1 inline h-4 w-4" />
                      Approved.{" "}
                      <Link href={`/dashboard/employees/${detail.approvedEmployeeId}`} className="font-semibold underline">
                        Open employee profile
                      </Link>
                    </div>
                  ) : (
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button variant="outline" size="sm" loading={acting === "CORRECTION"} disabled={!!acting} onClick={() => review("CORRECTION")}>
                        <RefreshCcw className="h-3.5 w-3.5" /> Request correction
                      </Button>
                      <Button variant="danger" size="sm" loading={acting === "REJECT"} disabled={!!acting} onClick={() => review("REJECT")}>
                        <ThumbsDown className="h-3.5 w-3.5" /> Reject
                      </Button>
                      <Button variant="success" size="sm" loading={acting === "APPROVE"} disabled={!!acting} onClick={() => review("APPROVE")}>
                        <UserCheck className="h-3.5 w-3.5" /> Approve & generate ID
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <p className="border-t border-slate-100 pt-4 text-xs text-slate-500">
                  You have view-only access. Approval requires the &ldquo;Approve or reject registrations&rdquo; permission.
                </p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ReviewSection({ title, items }: { title: string; items: [string, string][] }) {
  return (
    <div className="rounded-lg border border-slate-200">
      <p className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
        {title}
      </p>
      <dl className="divide-y divide-slate-50 px-3 py-1 text-xs">
        {items.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 py-1.5">
            <dt className="shrink-0 text-slate-500">{label}</dt>
            <dd className="text-right font-medium text-slate-800">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
