"use client";

import { useState, useEffect } from "react";
import {
  Calculator,
  CheckCircle,
  Clock,
  Search,
  Edit,
  ShieldCheck,
  Building,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type StatutoryRecord = {
  id: number;
  employeeCode: string;
  fullName: string;
  mobile: string;
  joiningDate: string;
  statusCode: string;
  department?: { id: number; name: string };
  location?: { id: number; name: string };
  pfDetail?: {
    id: number;
    uanNumber: string | null;
    pfMemberId: string | null;
    registrationDate: string | null;
    nominationStatus: string;
    nomineeName: string | null;
    verificationStatus: string;
    remarks: string | null;
  } | null;
  esiDetail?: {
    id: number;
    esicNumber: string | null;
    registrationDate: string | null;
    isEligible: boolean;
    dispensary: string | null;
    verificationStatus: string;
    remarks: string | null;
  } | null;
};

export function PfEsiManager() {
  const [records, setRecords] = useState<StatutoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Calculator modal
  const [isCalcOpen, setIsCalcOpen] = useState(false);
  const [basicWage, setBasicWage] = useState(15000);
  const [grossWage, setGrossWage] = useState(20000);
  const [calcResult, setCalcResult] = useState<{ pf: { pfWage: number; employeeContribution: number; employerTotal: number; employerEpf: number; employerEps: number; totalContribution: number }; esi: { isEligible: boolean; employeeContribution: number; employerContribution: number; totalContribution: number } } | null>(null);

  // Edit record modal
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState<StatutoryRecord | null>(null);

  // Edit form state
  const [uanNumber, setUanNumber] = useState("");
  const [pfMemberId, setPfMemberId] = useState("");
  const [pfDate, setPfDate] = useState("");
  const [nominationStatus, setNominationStatus] = useState("PENDING");
  const [nomineeName, setNomineeName] = useState("");
  const [pfStatus, setPfStatus] = useState("PENDING");

  const [esicNumber, setEsicNumber] = useState("");
  const [esiDate, setEsiDate] = useState("");
  const [isEligible, setIsEligible] = useState(true);
  const [dispensary, setDispensary] = useState("");
  const [esiStatus, setEsiStatus] = useState("PENDING");
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchRecords();
    calculateLive(15000, 20000);
  }, []);

  async function fetchRecords() {
    setLoading(true);
    try {
      const res = await fetch("/api/pf-esi?pageSize=100");
      if (res.ok) {
        const data = await res.json();
        setRecords(data.rows || []);
      }
    } catch {
      toast.error("Failed to load statutory records");
    } finally {
      setLoading(false);
    }
  }

  async function calculateLive(basic: number, gross: number) {
    try {
      const res = await fetch("/api/pf-esi/calculate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify({ basicPay: basic, grossPay: gross }),
      });
      if (res.ok) {
        const data = await res.json();
        setCalcResult(data);
      }
    } catch {
      // ignore
    }
  }

  function openEdit(rec: StatutoryRecord) {
    setSelectedEmp(rec);
    setUanNumber(rec.pfDetail?.uanNumber || "");
    setPfMemberId(rec.pfDetail?.pfMemberId || "");
    setPfDate(rec.pfDetail?.registrationDate ? rec.pfDetail.registrationDate.slice(0, 10) : "");
    setNominationStatus(rec.pfDetail?.nominationStatus || "PENDING");
    setNomineeName(rec.pfDetail?.nomineeName || "");
    setPfStatus(rec.pfDetail?.verificationStatus || "PENDING");

    setEsicNumber(rec.esiDetail?.esicNumber || "");
    setEsiDate(rec.esiDetail?.registrationDate ? rec.esiDetail.registrationDate.slice(0, 10) : "");
    setIsEligible(rec.esiDetail ? rec.esiDetail.isEligible : true);
    setDispensary(rec.esiDetail?.dispensary || "");
    setEsiStatus(rec.esiDetail?.verificationStatus || "PENDING");
    setRemarks(rec.pfDetail?.remarks || rec.esiDetail?.remarks || "");

    setIsEditOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmp) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/pf-esi/${selectedEmp.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pf: {
            uanNumber: uanNumber || undefined,
            pfMemberId: pfMemberId || undefined,
            registrationDate: pfDate || undefined,
            nominationStatus,
            nomineeName: nomineeName || undefined,
            verificationStatus: pfStatus,
            remarks: remarks || undefined,
          },
          esi: {
            esicNumber: esicNumber || undefined,
            registrationDate: esiDate || undefined,
            isEligible,
            dispensary: dispensary || undefined,
            verificationStatus: esiStatus,
            remarks: remarks || undefined,
          },
        }),
      });
      if (!res.ok) throw new Error("Save failed");
      toast.success("Statutory PF and ESI records updated");
      setIsEditOpen(false);
      fetchRecords();
    } catch {
      toast.error("Could not update statutory records");
    } finally {
      setSaving(false);
    }
  }

  const filtered = records.filter((r) => {
    if (statusFilter !== "ALL") {
      const pfMatch = r.pfDetail?.verificationStatus === statusFilter;
      const esiMatch = r.esiDetail?.verificationStatus === statusFilter;
      if (!pfMatch && !esiMatch) return false;
    }
    if (search) {
      const q = search.toLowerCase();
      const codeMatch = r.employeeCode.toLowerCase().includes(q);
      const nameMatch = r.fullName.toLowerCase().includes(q);
      const uanMatch = r.pfDetail?.uanNumber?.toLowerCase().includes(q);
      const esiMatch = r.esiDetail?.esicNumber?.toLowerCase().includes(q);
      if (!codeMatch && !nameMatch && !uanMatch && !esiMatch) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-indigo-600" />
            PF and ESI Statutory Records Management
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage employee UAN numbers, PF member accounts, ESIC insurance cards, and statutory contributions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => setIsCalcOpen(true)}
            className="flex items-center gap-1.5"
          >
            <Calculator className="w-4 h-4" />
            Statutory Calculator
          </Button>
        </div>
      </div>

      {/* Statutory Quick Overview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-indigo-700 uppercase">EPF Employee Contribution</div>
          <div className="text-2xl font-bold text-indigo-900 mt-1">12.0%</div>
          <div className="text-xs text-indigo-600 mt-1">Capped at basic wage ₹15,000/mo</div>
        </div>
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-blue-700 uppercase">EPF Employer Contribution</div>
          <div className="text-2xl font-bold text-blue-900 mt-1">12.0%</div>
          <div className="text-xs text-blue-600 mt-1">3.67% EPF + 8.33% EPS pension</div>
        </div>
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-emerald-700 uppercase">ESI Employee Contribution</div>
          <div className="text-2xl font-bold text-emerald-900 mt-1">0.75%</div>
          <div className="text-xs text-emerald-600 mt-1">Applicable if gross ≤ ₹21,000/mo</div>
        </div>
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-amber-700 uppercase">ESI Employer Contribution</div>
          <div className="text-2xl font-bold text-amber-900 mt-1">3.25%</div>
          <div className="text-xs text-amber-600 mt-1">Total ESI statutory rate 4.0%</div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3 bg-white p-4 rounded-xl border border-slate-200">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            placeholder="Search by Employee Code, Name, UAN, or ESIC Number..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <div className="w-full sm:w-56">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ALL">All Verification Statuses</option>
            <option value="PENDING">Pending Verification</option>
            <option value="VERIFIED">Verified</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <div className="p-12 text-center text-slate-400">Loading statutory records...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white p-12 text-center rounded-xl border border-slate-200">
          <ShieldCheck className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-700">No records found</h3>
          <p className="text-sm text-slate-400 mt-1">Select an employee to manage their PF and ESI credentials.</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Department & Store</th>
                  <th className="px-4 py-3">PF (UAN & Member ID)</th>
                  <th className="px-4 py-3">PF Status</th>
                  <th className="px-4 py-3">ESI (ESIC Number)</th>
                  <th className="px-4 py-3">ESI Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <div>{r.fullName}</div>
                      <div className="text-xs text-slate-400 font-mono">{r.employeeCode}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>{r.department?.name || "-"}</div>
                      <div className="text-slate-400">{r.location?.name || "-"}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {r.pfDetail?.uanNumber ? (
                        <div>
                          <span className="font-mono font-semibold text-indigo-700">UAN: {r.pfDetail.uanNumber}</span>
                          <div className="text-slate-400 font-mono">ID: {r.pfDetail.pfMemberId || "-"}</div>
                        </div>
                      ) : (
                        <span className="text-slate-400 italic">Not Registered</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {r.pfDetail?.verificationStatus === "VERIFIED" && (
                        <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                          <CheckCircle className="w-3.5 h-3.5" /> Verified
                        </span>
                      )}
                      {r.pfDetail?.verificationStatus === "PENDING" && (
                        <span className="text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" /> Pending
                        </span>
                      )}
                      {!r.pfDetail && <span className="text-xs text-slate-400">Empty</span>}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {r.esiDetail?.esicNumber ? (
                        <div>
                          <span className="font-mono font-semibold text-blue-700">ESI: {r.esiDetail.esicNumber}</span>
                          <div className="text-slate-400">{r.esiDetail.dispensary || "General Dispensary"}</div>
                        </div>
                      ) : (
                        <span className="text-slate-400 italic">Not Registered</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {r.esiDetail?.verificationStatus === "VERIFIED" && (
                        <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                          <CheckCircle className="w-3.5 h-3.5" /> Verified
                        </span>
                      )}
                      {r.esiDetail?.verificationStatus === "PENDING" && (
                        <span className="text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" /> Pending
                        </span>
                      )}
                      {!r.esiDetail && <span className="text-xs text-slate-400">Empty</span>}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openEdit(r)}
                        className="text-xs flex items-center gap-1 ml-auto"
                      >
                        <Edit className="w-3.5 h-3.5" /> Manage
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <form onSubmit={handleSave} className="space-y-5">
            <div>
              <h2 className="text-lg font-bold text-slate-800">
                Statutory Records for {selectedEmp?.fullName} ({selectedEmp?.employeeCode})
              </h2>
              <p className="text-xs text-slate-500">Update PF enrollment, UAN number, ESIC card, and approval status.</p>
            </div>

            {/* PF Section */}
            <div className="border border-indigo-100 rounded-xl p-4 bg-indigo-50/30 space-y-3">
              <h3 className="text-sm font-bold text-indigo-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-indigo-600" /> Provident Fund (PF) Enrollment
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600 mb-1 block">UAN Number</label>
                  <input
                    type="text"
                    placeholder="12-digit UAN"
                    value={uanNumber}
                    onChange={(e) => setUanNumber(e.target.value)}
                    className="w-full text-sm border border-slate-300 rounded-lg p-2 font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 mb-1 block">PF Member ID</label>
                  <input
                    type="text"
                    placeholder="e.g. KN/BNG/0012345/000/0001234"
                    value={pfMemberId}
                    onChange={(e) => setPfMemberId(e.target.value)}
                    className="w-full text-sm border border-slate-300 rounded-lg p-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 mb-1 block">PF Registration Date</label>
                  <input
                    type="date"
                    value={pfDate}
                    onChange={(e) => setPfDate(e.target.value)}
                    className="w-full text-sm border border-slate-300 rounded-lg p-2"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 mb-1 block">Nomination Status</label>
                  <select
                    value={nominationStatus}
                    onChange={(e) => setNominationStatus(e.target.value)}
                    className="w-full text-sm border border-slate-300 rounded-lg p-2"
                  >
                    <option value="PENDING">Pending Filing</option>
                    <option value="SUBMITTED">Form 2 / e-Nomination Submitted</option>
                    <option value="VERIFIED">Verified</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 mb-1 block">Nominee Full Name</label>
                  <input
                    type="text"
                    placeholder="Nominee Name"
                    value={nomineeName}
                    onChange={(e) => setNomineeName(e.target.value)}
                    className="w-full text-sm border border-slate-300 rounded-lg p-2"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 mb-1 block">PF Verification Status</label>
                  <select
                    value={pfStatus}
                    onChange={(e) => setPfStatus(e.target.value)}
                    className="w-full text-sm border border-slate-300 rounded-lg p-2 font-semibold"
                  >
                    <option value="PENDING">Pending Review</option>
                    <option value="VERIFIED">Verified & Approved</option>
                    <option value="REJECTED">Rejected</option>
                  </select>
                </div>
              </div>
            </div>

            {/* ESI Section */}
            <div className="border border-blue-100 rounded-xl p-4 bg-blue-50/30 space-y-3">
              <h3 className="text-sm font-bold text-blue-900 flex items-center gap-1.5">
                <Building className="w-4 h-4 text-blue-600" /> Employee State Insurance (ESI)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600 mb-1 block">ESIC Insurance Number</label>
                  <input
                    type="text"
                    placeholder="17-digit IP Number"
                    value={esicNumber}
                    onChange={(e) => setEsicNumber(e.target.value)}
                    className="w-full text-sm border border-slate-300 rounded-lg p-2 font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 mb-1 block">ESI Registration Date</label>
                  <input
                    type="date"
                    value={esiDate}
                    onChange={(e) => setEsiDate(e.target.value)}
                    className="w-full text-sm border border-slate-300 rounded-lg p-2"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 mb-1 block">ESI Dispensary / Hospital</label>
                  <input
                    type="text"
                    placeholder="Assigned Dispensary Name"
                    value={dispensary}
                    onChange={(e) => setDispensary(e.target.value)}
                    className="w-full text-sm border border-slate-300 rounded-lg p-2"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 mb-1 block">ESI Verification Status</label>
                  <select
                    value={esiStatus}
                    onChange={(e) => setEsiStatus(e.target.value)}
                    className="w-full text-sm border border-slate-300 rounded-lg p-2 font-semibold"
                  >
                    <option value="PENDING">Pending Review</option>
                    <option value="VERIFIED">Verified & Approved</option>
                    <option value="REJECTED">Rejected</option>
                  </select>
                </div>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600 mb-1 block">HR Notes / Remarks</label>
              <textarea
                rows={2}
                placeholder="Statutory documentation verification remarks..."
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="w-full text-sm border border-slate-300 rounded-lg p-2"
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button type="button" variant="outline" onClick={() => setIsEditOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving} className="bg-indigo-600 text-white">
                {saving ? "Saving..." : "Save Statutory Records"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Statutory Calculator Modal */}
      <Dialog open={isCalcOpen} onOpenChange={setIsCalcOpen}>
        <DialogContent className="max-w-lg">
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <Calculator className="w-5 h-5 text-indigo-600" /> Live Statutory Contribution Calculator
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-600 mb-1 block">Basic + DA Pay (₹)</label>
                <input
                  type="number"
                  value={basicWage}
                  onChange={(e) => {
                    const b = Number(e.target.value);
                    setBasicWage(b);
                    calculateLive(b, grossWage);
                  }}
                  className="w-full text-sm border border-slate-300 rounded-lg p-2"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 mb-1 block">Gross Monthly Pay (₹)</label>
                <input
                  type="number"
                  value={grossWage}
                  onChange={(e) => {
                    const g = Number(e.target.value);
                    setGrossWage(g);
                    calculateLive(basicWage, g);
                  }}
                  className="w-full text-sm border border-slate-300 rounded-lg p-2"
                />
              </div>
            </div>

            {calcResult && (
              <div className="space-y-3 pt-2">
                <div className="border border-indigo-100 rounded-lg p-3 bg-indigo-50/50 space-y-1 text-xs">
                  <div className="font-bold text-indigo-900 text-sm mb-1">PF Breakdown (12% of Basic up to ₹15,000)</div>
                  <div className="flex justify-between">
                    <span>Eligible PF Wage:</span>
                    <span className="font-semibold">₹{calcResult.pf.pfWage.toLocaleString("en-IN")}</span>
                  </div>
                  <div className="flex justify-between text-indigo-700">
                    <span>Employee Contribution (12%):</span>
                    <span className="font-bold">₹{calcResult.pf.employeeContribution.toLocaleString("en-IN")}</span>
                  </div>
                  <div className="flex justify-between text-indigo-700">
                    <span>Employer Contribution (12%):</span>
                    <span className="font-bold">₹{calcResult.pf.employerTotal.toLocaleString("en-IN")}</span>
                  </div>
                  <div className="flex justify-between text-slate-500 text-[11px] pl-3">
                    <span>- 3.67% to EPF:</span>
                    <span>₹{calcResult.pf.employerEpf.toLocaleString("en-IN")}</span>
                  </div>
                  <div className="flex justify-between text-slate-500 text-[11px] pl-3">
                    <span>- 8.33% to EPS Pension:</span>
                    <span>₹{calcResult.pf.employerEps.toLocaleString("en-IN")}</span>
                  </div>
                  <div className="border-t border-indigo-200 pt-1 flex justify-between font-bold text-indigo-900">
                    <span>Total Monthly PF Deposit:</span>
                    <span>₹{calcResult.pf.totalContribution.toLocaleString("en-IN")}</span>
                  </div>
                </div>

                <div className="border border-blue-100 rounded-lg p-3 bg-blue-50/50 space-y-1 text-xs">
                  <div className="font-bold text-blue-900 text-sm mb-1">ESI Breakdown (Eligible if Gross ≤ ₹21,000)</div>
                  <div className="flex justify-between">
                    <span>ESI Eligibility:</span>
                    <span className={calcResult.esi.isEligible ? "text-emerald-700 font-bold" : "text-slate-400"}>
                      {calcResult.esi.isEligible ? "Covered under ESI" : "Exempt (Gross > ₹21,000)"}
                    </span>
                  </div>
                  {calcResult.esi.isEligible && (
                    <>
                      <div className="flex justify-between text-blue-700">
                        <span>Employee Share (0.75%):</span>
                        <span className="font-bold">₹{calcResult.esi.employeeContribution.toLocaleString("en-IN")}</span>
                      </div>
                      <div className="flex justify-between text-blue-700">
                        <span>Employer Share (3.25%):</span>
                        <span className="font-bold">₹{calcResult.esi.employerContribution.toLocaleString("en-IN")}</span>
                      </div>
                      <div className="border-t border-blue-200 pt-1 flex justify-between font-bold text-blue-900">
                        <span>Total Monthly ESI Deposit:</span>
                        <span>₹{calcResult.esi.totalContribution.toLocaleString("en-IN")}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <Button variant="outline" onClick={() => setIsCalcOpen(false)}>Close</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
