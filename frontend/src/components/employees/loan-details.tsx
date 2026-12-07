"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Download, FileText, CreditCard, CalendarDays, AlertCircle, CheckCircle, Clock, Filter, ChevronDown, ChevronUp } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";

type Loan = {
  id: number;
  reference: string;
  category: string;
  purpose: string;
  principal: string;
  status: string;
  applicationDate: string;
  disbursementDate: string | null;
  firstRepaymentDate: string;
  tenure: number;
  monthlyInstallment: string;
  interestRate?: number | string;
  interestMethod?: string;
  totalInterest?: number | string;
  totalRepayment?: number | string;
  expectedCompletionDate?: string | null;
  actualCompletionDate?: string | null;
  approvedAt?: string | null;
  installments: Installment[];
  repayments: Repayment[];
  documents: LoanDocument[];
  guarantorEmployeeId?: number | null;
  guarantorName?: string | null;
  guarantorMobile?: string | null;
  guarantorRelationship?: string | null;
  guarantorDepartment?: string | null;
  guarantorDesignation?: string | null;
  guarantorLocation?: string | null;
  guarantorConfirmed?: boolean;
  events?: {
    id: number;
    action: string;
    details?: unknown;
    createdAt: string;
    actorId: number;
  }[];
};

type Installment = {
  number: number;
  dueDate: string;
  principal: number;
  interest: number;
  due: number;
  paid: number;
  remaining: number;
  status: string;
  paymentDate?: string | null;
  paymentReference?: string | null;
};

type Repayment = {
  id: number;
  amount: string;
  paymentDate: string;
  reference: string;
  reversedAt?: string | null;
  remarks?: string | null;
};

type LoanDocument = {
  id: number;
  name: string;
  category: string;
  status: string;
  versions: { version: number; mimeType: string; size: number; createdAt: string }[];
};

type LoanSummary = {
  totalPrincipal: number;
  totalApproved: number;
  totalDisbursed: number;
  totalRepaid: number;
  totalOutstanding: number;
  totalMonthlyEMI: number;
  totalRemainingInstallments: number;
  nextDueDate: string | null;
};

const money = (value: number | string | bigint) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(value) / 100);

const formatDate = (dateStr?: string | null | Date) => {
  if (!dateStr) return "—";
  const date = new Date(dateStr + (typeof dateStr === "string" ? "T00:00:00.000Z" : ""));
  return date.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
};

const formatDateShort = (dateStr?: string | null | Date) => {
  if (!dateStr) return "—";
  const date = new Date(dateStr + (typeof dateStr === "string" ? "T00:00:00.000Z" : ""));
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
};

export function LoanDetails({ employeeId, permissions }: { employeeId: number; permissions: string[] }) {
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedLoan, setSelectedLoan] = useState<Loan | null>(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [filterStatus, setFilterStatus] = useState<"all" | "paid" | "pending" | "overdue" | "partial">("all");
  const [pdfLoading, setPdfLoading] = useState(false);
  const [excelLoading, setExcelLoading] = useState(false);

  const allowed = (key: string) => permissions.includes(key);

  useEffect(() => {
    fetchLoans();
  }, [employeeId]);

  async function fetchLoans() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/loans?employeeId=${employeeId}`);
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to fetch loans");
      }
      const data = await res.json();
      setLoans(data.loans || []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  // Calculate summary across all loans
  const summary: LoanSummary = {
    totalPrincipal: loans.reduce((sum, l) => sum + Number(l.principal), 0),
    totalApproved: loans.filter(l => l.status !== "REJECTED" && l.status !== "PENDING").reduce((sum, l) => sum + Number(l.principal), 0),
    totalDisbursed: loans.filter(l => l.status === "ACTIVE" || l.status === "CLOSED").reduce((sum, l) => sum + Number(l.principal), 0),
    totalRepaid: loans.reduce((sum, l) => sum + l.installments.reduce((s, i) => s + i.paid, 0), 0),
    totalOutstanding: loans.reduce((sum, l) => sum + l.installments.reduce((s, i) => s + i.remaining, 0), 0),
    totalMonthlyEMI: loans.filter(l => l.status === "ACTIVE").reduce((sum, l) => sum + Number(l.monthlyInstallment), 0),
    totalRemainingInstallments: loans.reduce((sum, l) => sum + l.installments.filter(i => i.remaining > 0).length, 0),
    nextDueDate: loans.flatMap(l => l.installments.filter(i => i.remaining > 0).map(i => i.dueDate)).sort()[0] || null,
  };

  // Filtered installments for repayment tab
  const allInstallments = loans.flatMap(loan =>
    loan.installments.map(inst => ({ ...inst, loanReference: loan.reference, loanId: loan.id }))
  );

  const filteredInstallments = allInstallments.filter(inst => {
    if (filterStatus === "all") return true;
    if (filterStatus === "paid") return inst.status === "PAID";
    if (filterStatus === "pending") return inst.status === "PENDING";
    if (filterStatus === "overdue") return inst.status === "PENDING" && new Date(inst.dueDate + "T00:00:00.000Z") < new Date();
    if (filterStatus === "partial") return inst.status === "PARTIAL";
    return true;
  });

  const downloadPDF = async (loan: Loan) => {
    setPdfLoading(true);
    try {
      const res = await fetch(`/api/loans/statements/pdf?loanId=${loan.id}`);
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to generate PDF");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `BSC-Loan-Statement-${loan.reference}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("Loan statement downloaded");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPdfLoading(false);
    }
  };

  const downloadExcel = async (loan: Loan) => {
    setExcelLoading(true);
    try {
      const res = await fetch(`/api/loans/excel?loanId=${loan.id}&format=xlsx`);
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to generate Excel");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `BSC-Loan-Statement-${loan.reference}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("Loan statement downloaded as Excel");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setExcelLoading(false);
    }
  };

  if (loading) {
    return (
      <Card className="p-8 text-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600 mx-auto mb-2" />
        <p className="text-slate-500">Loading loan details...</p>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="p-8 text-center">
        <AlertCircle className="mx-auto h-12 w-12 text-rose-500 mb-3" />
        <h3 className="font-semibold text-rose-700">Failed to load loan details</h3>
        <p className="text-sm text-slate-500 mt-1">{error}</p>
        <Button variant="outline" className="mt-4" onClick={fetchLoans}>Retry</Button>
      </Card>
    );
  }

  if (loans.length === 0) {
    return (
      <Card className="p-8 text-center">
        <CreditCard className="mx-auto h-12 w-12 text-slate-300 mb-3" />
        <h3 className="font-medium text-slate-900 mb-1">No loans found</h3>
        <p className="text-sm text-slate-500">This employee has no loan records in the system.</p>
        {allowed("loans.create") && (
          <Button className="mt-4" onClick={() => window.location.href = "/dashboard/loans"}>
            Create Loan Application
          </Button>
        )}
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5 border-l-4 border-brand-500">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Total Principal</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{money(summary.totalPrincipal)}</p>
            </div>
            <CreditCard className="h-8 w-8 text-brand-500" />
          </div>
        </Card>
        <Card className="p-5 border-l-4 border-emerald-500">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Total Repaid</p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">{money(summary.totalRepaid)}</p>
            </div>
            <CheckCircle className="h-8 w-8 text-emerald-500" />
          </div>
        </Card>
        <Card className="p-5 border-l-4 border-rose-500">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Outstanding Balance</p>
              <p className="mt-1 text-2xl font-bold text-rose-700">{money(summary.totalOutstanding)}</p>
            </div>
            <CreditCard className="h-8 w-8 text-rose-500" />
          </div>
        </Card>
        <Card className="p-5 border-l-4 border-amber-500">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Monthly EMI</p>
              <p className="mt-1 text-2xl font-bold text-amber-700">{money(summary.totalMonthlyEMI)}</p>
            </div>
            <CalendarDays className="h-8 w-8 text-amber-500" />
          </div>
        </Card>
        <Card className="p-5 border-l-4 border-blue-500">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Remaining EMIs</p>
              <p className="mt-1 text-2xl font-bold text-blue-700">{summary.totalRemainingInstallments}</p>
            </div>
            <Clock className="h-8 w-8 text-blue-500" />
          </div>
        </Card>
        <Card className="p-5 border-l-4 border-purple-500">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Next EMI Due</p>
              <p className="mt-1 text-xl font-bold text-purple-700">{summary.nextDueDate ? formatDate(summary.nextDueDate) : "—"}</p>
            </div>
            <CalendarDays className="h-8 w-8 text-purple-500" />
          </div>
        </Card>
      </div>

      {/* Loan Selector + Tabs */}
      <Card>
        <Tabs defaultValue="overview" onValueChange={setActiveTab}>
          <TabsList className="grid w-full grid-cols-4 p-1 bg-slate-50/80 border-b border-slate-200">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="repayments">Repayment Schedule</TabsTrigger>
            <TabsTrigger value="documents">Documents</TabsTrigger>
            <TabsTrigger value="audit">Audit Trail</TabsTrigger>
          </TabsList>

          {/* Overview Tab */}
          <TabsContent value="overview" className="p-6 space-y-6">
            {/* Loan Selector */}
            {loans.length > 1 && (
              <div className="mb-4">
                <label className="block text-xs font-semibold text-slate-700 mb-2">Select Loan</label>
                <select
                  value={selectedLoan?.id?.toString() || ""}
                  onChange={(e) => {
                    const loan = loans.find(l => l.id === Number(e.target.value));
                    setSelectedLoan(loan || null);
                  }}
                  className="rounded border border-slate-300 px-3 py-2 text-sm w-full sm:w-[300px]"
                >
                  {loans.map(l => (
                    <option key={l.id} value={l.id.toString()}>
                      {l.reference} — {l.category} — {money(l.principal)} — {l.status}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Loan Details for Selected Loan */}
            {selectedLoan && (
              <>
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div>
                      <h3 className="font-bold text-slate-900">{selectedLoan.reference}</h3>
                      <p className="text-xs text-slate-500">{selectedLoan.category} · {selectedLoan.purpose}</p>
                    </div>
                    <Badge tone={
                      selectedLoan.status === "ACTIVE" ? "green" :
                      selectedLoan.status === "APPROVED" ? "blue" :
                      selectedLoan.status === "CLOSED" ? "slate" :
                      selectedLoan.status === "PENDING" ? "amber" : "red"
                    }>{selectedLoan.status}</Badge>
                  </div>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <p className="text-xs text-slate-500">Loan ID</p>
                      <p className="font-mono font-bold text-brand-700">{selectedLoan.reference}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Category</p>
                      <p className="font-medium text-slate-900">{selectedLoan.category}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Principal</p>
                      <p className="font-bold text-slate-900">{money(selectedLoan.principal)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Monthly EMI</p>
                      <p className="font-bold text-amber-700">{money(selectedLoan.monthlyInstallment)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Tenure</p>
                      <p className="font-medium text-slate-900">{selectedLoan.tenure} months</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Interest Rate</p>
                      <p className="font-medium text-slate-900">
                        {selectedLoan.interestRate ? `${Number(selectedLoan.interestRate).toFixed(2)}% (${selectedLoan.interestMethod || "ZERO_INTEREST"})` : "0% (ZERO_INTEREST)"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Application Date</p>
                      <p className="font-medium text-slate-900">{formatDate(selectedLoan.applicationDate)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Approval Date</p>
                      <p className="font-medium text-slate-900">{formatDate(selectedLoan.approvedAt)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Disbursement Date</p>
                      <p className="font-medium text-slate-900">{formatDate(selectedLoan.disbursementDate)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">First EMI Date</p>
                      <p className="font-medium text-slate-900">{formatDate(selectedLoan.firstRepaymentDate)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Expected Completion</p>
                      <p className="font-medium text-slate-900">{formatDate(selectedLoan.expectedCompletionDate)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Actual Completion</p>
                      <p className="font-medium text-slate-900">{formatDate(selectedLoan.actualCompletionDate)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Outstanding</p>
                      <p className="font-bold text-rose-700">{money(selectedLoan.installments.reduce((s, i) => s + i.remaining, 0))}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Total Repaid</p>
                      <p className="font-bold text-emerald-700">{money(selectedLoan.installments.reduce((s, i) => s + i.paid, 0))}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Total Interest</p>
                      <p className="font-medium text-slate-900">{money(selectedLoan.totalInterest || 0)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Total Repayment</p>
                      <p className="font-bold text-slate-900">{money(selectedLoan.totalRepayment || 0)}</p>
                    </div>
                  </div>
                </div>

                {/* Guarantor Details */}
                {selectedLoan.guarantorName && (
                  <Card className="p-5 bg-blue-50 border-blue-100">
                    <h4 className="font-semibold text-blue-900 mb-3 flex items-center gap-2">
                      <CreditCard className="h-5 w-5" /> Guarantor Details
                    </h4>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
                      <div><p className="text-blue-700">Name</p><p className="font-medium text-slate-900">{selectedLoan.guarantorName}</p></div>
                      {selectedLoan.guarantorEmployeeId && <div><p className="text-blue-700">Employee ID</p><p className="font-mono font-bold text-brand-700">{selectedLoan.guarantorEmployeeId}</p></div>}
                      {selectedLoan.guarantorMobile && <div><p className="text-blue-700">Mobile</p><p className="font-medium text-slate-900">{selectedLoan.guarantorMobile}</p></div>}
                      {selectedLoan.guarantorRelationship && <div><p className="text-blue-700">Relationship</p><p className="font-medium text-slate-900">{selectedLoan.guarantorRelationship}</p></div>}
                      {selectedLoan.guarantorDepartment && <div><p className="text-blue-700">Department</p><p className="font-medium text-slate-900">{selectedLoan.guarantorDepartment}</p></div>}
                      {selectedLoan.guarantorDesignation && <div><p className="text-blue-700">Designation</p><p className="font-medium text-slate-900">{selectedLoan.guarantorDesignation}</p></div>}
                      {selectedLoan.guarantorLocation && <div><p className="text-blue-700">Location</p><p className="font-medium text-slate-900">{selectedLoan.guarantorLocation}</p></div>}
                      <div><p className="text-blue-700">Confirmed</p><Badge tone={selectedLoan.guarantorConfirmed ? "green" : "amber"}>{selectedLoan.guarantorConfirmed ? "Yes" : "No"}</Badge></div>
                    </div>
                  </Card>
                )}

                {/* Action Buttons */}
                <div className="flex flex-wrap gap-2">
                  {allowed("loans.export") && (
                    <>
                      <Button variant="outline" size="sm" onClick={() => downloadPDF(selectedLoan!)} disabled={pdfLoading} className="flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5" />
                        {pdfLoading ? "Generating..." : "Download PDF Statement"}
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => downloadExcel(selectedLoan!)} disabled={excelLoading} className="flex items-center gap-1.5">
                        <Download className="h-3.5 w-3.5" />
                        {excelLoading ? "Generating..." : "Download Excel Statement"}
                      </Button>
                    </>
                  )}
                  {allowed("loans.repay") && selectedLoan.status === "ACTIVE" && (
                    <Button variant="outline" size="sm" onClick={() => window.location.href = `/dashboard/loans?loanId=${selectedLoan!.id}`} className="flex items-center gap-1.5">
                      Record Repayment
                    </Button>
                  )}
                </div>
              </>
            )}

            {/* Default - show first loan or prompt */}
            {!selectedLoan && loans.length > 0 && (
              <div className="text-center py-8">
                <p className="text-slate-500">Select a loan from the dropdown above to view details.</p>
              </div>
            )}
            {!selectedLoan && loans.length === 1 && (
              <>
                <script dangerouslySetInnerHTML={{ __html: "(() => { const sel = document.querySelector('select'); if(sel) sel.dispatchEvent(new Event('change')); })()" }} />
              </>
            )}
          </TabsContent>

          {/* Repayment Schedule Tab */}
          <TabsContent value="repayments" className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-semibold text-slate-900">EMI Repayment Schedule</h3>
              <div className="flex items-center gap-2">
                <Filter className="h-4 w-4 text-slate-400" />
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value as typeof filterStatus)}
                  className="rounded border border-slate-300 px-3 py-1.5 text-sm"
                >
                  <option value="all">All</option>
                  <option value="paid">Paid</option>
                  <option value="pending">Pending</option>
                  <option value="overdue">Overdue</option>
                  <option value="partial">Partially Paid</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b">
                    {["EMI #", "Due Date", "Loan", "Principal", "Interest", "Total EMI", "Paid", "Payment Date", "Remaining", "Status"].map(h => (
                      <th key={h} className="p-3 font-semibold text-slate-700">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredInstallments.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-8 text-center text-slate-500">No installments match the selected filter.</td>
                    </tr>
                  ) : (
                    filteredInstallments.map(inst => (
                      <tr key={`${inst.loanId}-${inst.number}`} className="border-t hover:bg-slate-50/50">
                        <td className="p-3 font-mono text-slate-900">{inst.number}</td>
                        <td className="p-3 text-slate-700">{formatDateShort(inst.dueDate)}</td>
                        <td className="p-3 font-mono text-brand-700">{inst.loanReference}</td>
                        <td className="p-3 text-slate-900">{money(inst.principal)}</td>
                        <td className="p-3 text-slate-600">{money(inst.interest)}</td>
                        <td className="p-3 font-semibold text-slate-900">{money(inst.due)}</td>
                        <td className="p-3 text-emerald-700">{money(inst.paid)}</td>
                        <td className="p-3 text-slate-600">{inst.paymentDate ? formatDateShort(inst.paymentDate) : "—"}</td>
                        <td className="p-3 font-bold text-rose-700">{money(inst.remaining)}</td>
                        <td className="p-3">
                          <Badge tone={
                            inst.status === "PAID" ? "green" :
                            inst.status === "PARTIAL" ? "amber" :
                            inst.status === "PENDING" && new Date(inst.dueDate + "T00:00:00.000Z") < new Date() ? "red" : "slate"
                          }>{inst.status}</Badge>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Showing {filteredInstallments.length} of {allInstallments.length} installments</span>
            </div>
          </TabsContent>

          {/* Documents Tab */}
          <TabsContent value="documents" className="p-6 space-y-4">
            <h3 className="font-semibold text-slate-900">Loan Documents</h3>
            {loans.flatMap(l => l.documents).length === 0 ? (
              <Card className="p-8 text-center">
                <FileText className="mx-auto h-12 w-12 text-slate-300 mb-3" />
                <p className="text-slate-500">No documents attached to any loans.</p>
              </Card>
            ) : (
              <div className="space-y-3">
                {loans.map(loan => (
                  loan.documents.length > 0 && (
                    <div key={loan.id} className="space-y-2">
                      <h4 className="font-medium text-slate-900 text-sm">{loan.reference} — {loan.category}</h4>
                      <div className="space-y-2 ml-4">
                        {loan.documents.map(doc => (
                          <Card key={doc.id} className="p-3 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <FileText className="h-5 w-5 text-slate-400" />
                              <div>
                                <p className="font-medium text-slate-900">{doc.name}</p>
                                <p className="text-xs text-slate-500">{doc.category} · v{doc.versions[0]?.version || 1} · {doc.versions[0] ? `${Math.round(doc.versions[0].size / 1024)} KB` : ""}</p>
                              </div>
                            </div>
                            <Badge tone={
                              doc.status === "APPROVED" ? "green" :
                              doc.status === "REJECTED" ? "red" : "amber"
                            }>{doc.status}</Badge>
                          </Card>
                        ))}
                      </div>
                    </div>
                  )))}
              </div>
            )}
          </TabsContent>

          {/* Audit Trail Tab */}
          <TabsContent value="audit" className="p-6 space-y-4">
            <h3 className="font-semibold text-slate-900">Loan Audit Trail</h3>
            {loans.flatMap(l => l.events || []).length === 0 ? (
              <Card className="p-8 text-center">
                <FileText className="mx-auto h-12 w-12 text-slate-300 mb-3" />
                <p className="text-slate-500">No audit events recorded.</p>
              </Card>
            ) : (
              <div className="space-y-3">
                {loans.map(loan => (
                  (loan.events || []).length > 0 && (
                    <div key={loan.id} className="space-y-2">
                      <h4 className="font-medium text-slate-900 text-sm">{loan.reference} — {loan.category}</h4>
                      <div className="space-y-2 ml-4 border-l-2 border-brand-200 pl-4">
                        {(loan.events || []).slice(0, 20).map((event: any) => (
                          <div key={event.id} className="relative pb-3 last:pb-0">
                            <span className="absolute -left-[8px] top-1 h-2 w-2 rounded-full bg-brand-500" />
                            <p className="text-sm font-semibold text-brand-900 uppercase">{event.action}</p>
                            <p className="text-xs text-slate-600">{event.details ? JSON.stringify(event.details) : "No details"}</p>
                            <p className="text-xs text-slate-400">
                              {formatDate(event.createdAt)} · by Actor ID: {event.actorId}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </Card>
    </div>
  );
}