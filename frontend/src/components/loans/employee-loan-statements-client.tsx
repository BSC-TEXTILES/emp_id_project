"use client";
import { useCallback, useEffect, useState } from "react";
import { EmployeePicker, type PickedEmployee } from "@/components/employees/employee-picker";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { format } from "date-fns";
import { Download, FileText, Search, User, Building2 } from "lucide-react";
import { MasterLoanRegisterTable } from "./master-loan-register-table";

type Employee = { id: number; fullName: string; employeeCode: string; mobile: string; photoPath?: string; location?: { name: string }; department?: { name: string }; designation?: { name: string }; section?: { name: string }; joiningDate?: string; };
type LoanEmployee = Employee & { photoPath?: string };
type Loan = {
  id: number;
  reference: string;
  category: string;
  purpose: string;
  principal: string;
  tenure: number;
  applicationDate: string;
  approvalDate?: string | null;
  disbursementDate?: string | null;
  firstRepaymentDate: string;
  status: string;
  interestRate?: number | string;
  interestMethod?: string;
  totalInterest?: number | string;
  totalRepayment?: number | string;
  expectedCompletionDate?: string | null;
  actualCompletionDate?: string | null;
  guarantorEmployeeId?: number | null;
  guarantorName?: string | null;
  guarantorMobile?: string | null;
  guarantorRelationship?: string | null;
  guarantorDepartment?: string | null;
  guarantorDesignation?: string | null;
  guarantorLocation?: string | null;
  guarantorPhotoPath?: string | null;
  guarantorConfirmed?: boolean;
  installments: Installment[];
  repayments: Repayment[];
  documents: Document[];
  employee: LoanEmployee;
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
  remarks?: string;
};
type Document = {
  id: number;
  name: string;
  category: string;
  status: string;
  versions: { version: number; mimeType: string; size: number; createdAt: string }[];
};

const money = (value: number | string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(value) / 100);

const formatDate = (dateStr?: string | null) => dateStr ? new Date(dateStr + "T00:00:00.000Z").toLocaleDateString("en-IN") : "—";

export function EmployeeLoanStatementsClient({ permissions }: { permissions: string[] }) {
  const [employee, setEmployee] = useState<PickedEmployee | null>(null);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedLoan, setSelectedLoan] = useState<Loan | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [consolidatedPdf, setConsolidatedPdf] = useState(false);

  const allowed = (key: string) => permissions.includes(key);

  const fetchLoans = useCallback(async (empId: number) => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch(`/api/loans/statements?employeeId=${empId}`);
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      setLoans(data.loans || []);
    } catch (e) {
      setError((e as Error).message);
      setLoans([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (employee) {
      fetchLoans(employee.id);
    } else {
      setLoans([]);
    }
  }, [employee, fetchLoans]);

  const generatePDF = async (loan: Loan, isConsolidated = false) => {
    setPdfLoading(true);
    try {
      const params = new URLSearchParams({ loanId: String(loan.id) });
      if (isConsolidated) params.set("consolidated", "true");
      const r = await fetch(`/api/loans/statements/pdf?${params.toString()}`);
      if (!r.ok) {
        const data = await r.json();
        throw Error(data.error || "Failed to generate PDF");
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `BSC-Loan-Statement-${loan.employee?.employeeCode || "employee"}-${loan.reference}${isConsolidated ? "-consolidated" : ""}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(isConsolidated ? "Consolidated statement downloaded" : "Loan statement downloaded");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPdfLoading(false);
    }
  };

  const handleDownloadAll = async () => {
    if (!employee) return;
    setPdfLoading(true);
    try {
      const r = await fetch(`/api/loans/statements/pdf?employeeId=${employee.id}&consolidated=true`);
      if (!r.ok) {
        const data = await r.json();
        throw Error(data.error || "Failed to generate PDF");
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `BSC-Loan-Statement-${employee.employeeCode}-consolidated.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("Consolidated statement downloaded");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPdfLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="page-title">Employee Loan Statements</h1>
        <p className="text-sm text-slate-500">
          Search for an employee to view their loan portfolio and download professional PDF statements
        </p>
      </header>

      {/* Employee Search */}
      <Card className="p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4">
          <h2 className="font-bold text-slate-900">Select Employee</h2>
        </div>
        <EmployeePicker
          selectedId={employee?.id ?? null}
          selectedDisplay={employee ? `${employee.fullName} (${employee.employeeCode})` : null}
          onSelect={setEmployee}
          label=""
          placeholder="Search employee by name, ID (e.g. BSC-DVG-0001), or mobile..."
        />
      </Card>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {employee && loans.length > 0 && (
        <>
          {/* Employee Profile Header */}
          <Card className="p-5">
            <div className="flex flex-wrap items-center gap-4">
              {loans[0].employee.photoPath && (
                <img src={loans[0].employee.photoPath} alt="" className="h-20 w-20 rounded-full object-cover border-2 border-brand-200" />
              )}
              <div className="flex-1 min-w-0">
                <h3 className="text-xl font-bold text-slate-900 truncate">{loans[0].employee.fullName}</h3>
                <p className="text-sm text-slate-500">
                  <span className="font-mono text-brand-700">{loans[0].employee.employeeCode}</span>
                  {loans[0].employee.mobile && ` · ${loans[0].employee.mobile}`}
                </p>
                <div className="mt-2 flex flex-wrap gap-4 text-xs text-slate-600">
                  {loans[0].employee.department?.name && <span>Dept: <b>{loans[0].employee.department.name}</b></span>}
                  {loans[0].employee.designation?.name && <span>Desig: <b>{loans[0].employee.designation.name}</b></span>}
                  {loans[0].employee.section?.name && <span>Section: <b>{loans[0].employee.section.name}</b></span>}
                  {loans[0].employee.location?.name && <span>Location: <b>{loans[0].employee.location.name}</b></span>}
                  {loans[0].employee.joiningDate && <span>Joined: <b>{formatDate(loans[0].employee.joiningDate)}</b></span>}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 ml-auto">
                {loans.length > 1 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleDownloadAll}
                    disabled={pdfLoading}
                    className="flex items-center gap-1.5"
                  >
                    <Download className="h-4 w-4" />
                    Download All Loans (Consolidated)
                  </Button>
                )}
              </div>
            </div>
          </Card>

          <MasterLoanRegisterTable
            title={`29-Column Master Loan Register — ${loans[0].employee.fullName} (${loans[0].employee.employeeCode})`}
            employeeId={employee.id}
            compact
          />

          {/* Loans List */}
          {loading ? (
            <Card className="p-8 text-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600 mx-auto mb-2" />
              <p className="text-slate-500">Loading loan portfolio...</p>
            </Card>
          ) : loans.length === 0 ? (
            <Card className="p-8 text-center">
              <User className="mx-auto h-12 w-12 text-slate-300 mb-3" />
              <h3 className="font-medium text-slate-900 mb-1">No loans found</h3>
              <p className="text-slate-500">This employee has no loan records in the system.</p>
            </Card>
          ) : (
            <div className="space-y-4">
              <h2 className="font-bold text-slate-900">Loan Portfolio ({loans.length} loans)</h2>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {loans.map((loan) => (
                  <Card key={loan.id} className="p-5 hover:shadow-md transition-shadow border-l-4 border-brand-500">
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div>
                        <h3 className="font-bold text-slate-900">{loan.reference}</h3>
                        <p className="text-xs text-slate-500">{loan.category}</p>
                      </div>
                      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-bold ${
                        loan.status === "ACTIVE" ? "bg-emerald-100 text-emerald-800" :
                        loan.status === "APPROVED" ? "bg-blue-100 text-blue-800" :
                        loan.status === "CLOSED" ? "bg-slate-100 text-slate-700" :
                        loan.status === "PENDING" ? "bg-amber-100 text-amber-800" :
                        "bg-rose-100 text-rose-800"
                      }`}>
                        {loan.status}
                      </span>
                    </div>

                    <div className="space-y-2 text-sm">
                      <div className="flex justify-between">
                        <span className="text-slate-600">Principal</span>
                        <span className="font-bold text-slate-900">{money(loan.principal)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">Outstanding</span>
                        <span className="font-bold text-rose-700">{money(loan.installments.reduce((sum, i) => sum + i.remaining, 0))}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">Next Due</span>
                        <span className="font-medium text-slate-800">
                          {loan.installments.find(i => i.remaining > 0)?.dueDate ? formatDate(loan.installments.find(i => i.remaining > 0)!.dueDate) : "—"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">Tenure</span>
                        <span className="font-medium text-slate-800">
                          {loan.installments.filter(i => i.status === "PAID").length} / {loan.tenure} paid
                        </span>
                      </div>
                      {loan.interestRate && loan.interestRate !== "0" && (
                        <div className="flex justify-between text-xs text-amber-700 bg-amber-50 px-2 py-1 rounded">
                          <span>Interest: {Number(loan.interestRate).toFixed(2)}% ({loan.interestMethod})</span>
                          <span>Total: {money(loan.totalInterest || 0)}</span>
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2 pt-3 border-t">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex items-center gap-1.5 flex-1"
                        onClick={() => generatePDF(loan)}
                        disabled={pdfLoading}
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Download Statement
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedLoan(loan)}
                        className="flex items-center gap-1.5"
                      >
                        <Search className="h-3.5 w-3.5" />
                        View Details
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {/* Loan Detail Modal */}
          {selectedLoan && (
            <Dialog open={!!selectedLoan} onOpenChange={(open) => !open && setSelectedLoan(null)}>
              <DialogContent title={`Loan Details — ${selectedLoan.reference}`} className="max-w-4xl max-h-[90vh] overflow-y-auto p-5">
                <div className="space-y-6">
                  {/* Loan Info */}
                  <div className="grid gap-4 md:grid-cols-3 p-4 bg-slate-50 rounded-xl">
                    <div>
                      <p className="text-xs text-slate-500 uppercase font-semibold">Principal</p>
                      <p className="text-xl font-bold text-slate-900">{money(selectedLoan.principal)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 uppercase font-semibold">Total Outstanding</p>
                      <p className="text-xl font-bold text-rose-700">{money(selectedLoan.installments.reduce((sum, i) => sum + i.remaining, 0))}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 uppercase font-semibold">Status</p>
                      <p className="text-lg font-bold capitalize">{selectedLoan.status.toLowerCase()}</p>
                    </div>
                  </div>

                  {/* Installment Schedule */}
                  <div>
                    <h3 className="font-bold text-slate-800 mb-3">Repayment Schedule</h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b">
                            {["#", "Due Date", "Principal", "Interest", "EMI Due", "Paid", "Remaining", "Status", "Payment Date", "Payment Ref"].map((h) => (
                              <th className="p-2 font-semibold text-slate-700" key={h}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {selectedLoan.installments.map((inst) => (
                            <tr key={inst.number} className="border-t">
                              <td className="p-2 font-mono">{inst.number}</td>
                              <td className="p-2">{formatDate(inst.dueDate)}</td>
                              <td className="p-2">{money(inst.principal)}</td>
                              <td className="p-2">{money(inst.interest)}</td>
                              <td className="p-2">{money(inst.due)}</td>
                              <td className="p-2 text-emerald-700">{money(inst.paid)}</td>
                              <td className="p-2 font-bold">{money(inst.remaining)}</td>
                              <td className="p-2">
                                <span className={`px-1.5 py-0.5 rounded font-bold ${inst.status === "PAID" ? "bg-emerald-100 text-emerald-800" : inst.status === "PARTIAL" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}>
                                  {inst.status}
                                </span>
                              </td>
                              <td className="p-2">{inst.paymentDate ? formatDate(inst.paymentDate) : "—"}</td>
                              <td className="p-2 font-mono text-xs">{inst.paymentReference || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Repayment History */}
                  {selectedLoan.repayments.length > 0 && (
                    <div>
                      <h3 className="font-bold text-slate-800 mb-3">Repayment History</h3>
                      <div className="space-y-2">
                        {selectedLoan.repayments.map((rep) => (
                          <div key={rep.id} className="flex flex-wrap items-center justify-between gap-2 p-3 border rounded-lg bg-white text-xs">
                            <div>
                              <span className="font-bold">{formatDate(rep.paymentDate)}</span> · Ref:{" "}
                              <span className="font-mono font-medium">{rep.reference}</span> · Amount:{" "}
                              <span className="font-bold text-emerald-800">{money(rep.amount)}</span>
                              {rep.reversedAt && <span className="ml-2 text-rose-700 font-bold">(REVERSED)</span>}
                            </div>
                            {rep.remarks && <span className="text-slate-600 italic">{rep.remarks}</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Documents */}
                  {selectedLoan.documents.length > 0 && (
                    <div>
                      <h3 className="font-bold text-slate-800 mb-3">Attached Documents</h3>
                      <div className="space-y-2">
                        {selectedLoan.documents.map((doc) => (
                          <div key={doc.id} className="flex items-center justify-between p-3 border rounded-lg bg-white">
                            <div className="flex items-center gap-3">
                              <FileText className="h-5 w-5 text-slate-400" />
                              <div>
                                <p className="font-medium text-slate-900">{doc.name}</p>
                                <p className="text-xs text-slate-500">{doc.category} · v{doc.versions[0]?.version || 1}</p>
                              </div>
                            </div>
                            <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                              doc.status === "APPROVED" ? "bg-emerald-100 text-emerald-800" :
                              doc.status === "REJECTED" ? "bg-rose-100 text-rose-800" :
                              "bg-amber-100 text-amber-800"
                            }`}>{doc.status}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Guarantor Info */}
                  {selectedLoan.guarantorName && (
                    <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl">
                      <h4 className="font-semibold text-blue-900 mb-2">Guarantor Details</h4>
                      <div className="grid gap-2 sm:grid-cols-2 text-sm">
                        <div><span className="text-blue-700">Name:</span> <b>{selectedLoan.guarantorName}</b></div>
                        {selectedLoan.guarantorMobile && <div><span className="text-blue-700">Mobile:</span> <b>{selectedLoan.guarantorMobile}</b></div>}
                        {selectedLoan.guarantorRelationship && <div><span className="text-blue-700">Relation:</span> <b>{selectedLoan.guarantorRelationship}</b></div>}
                        {selectedLoan.guarantorDepartment && <div><span className="text-blue-700">Department:</span> <b>{selectedLoan.guarantorDepartment}</b></div>}
                        {selectedLoan.guarantorDesignation && <div><span className="text-blue-700">Designation:</span> <b>{selectedLoan.guarantorDesignation}</b></div>}
                        {selectedLoan.guarantorLocation && <div><span className="text-blue-700">Location:</span> <b>{selectedLoan.guarantorLocation}</b></div>}
                        <div><span className="text-blue-700">Confirmed:</span> <b>{selectedLoan.guarantorConfirmed ? "Yes" : "No"}</b></div>
                      </div>
                    </div>
                  )}
                </div>
              </DialogContent>
            </Dialog>
          )}
        </>
      )}
    </div>
  );
}