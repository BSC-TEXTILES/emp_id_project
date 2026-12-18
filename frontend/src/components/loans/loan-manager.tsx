"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { LoanExcel } from "./loan-excel";
import { BulkRecovery } from "./bulk-recovery";
import { LoanAnalyticsPanel } from "./loan-analytics-panel";
import { MasterLoanRegisterTable } from "./master-loan-register-table";
import { EmployeePicker, type PickedEmployee } from "@/components/employees/employee-picker";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Form, FormField, FormItem, FormLabel, FormControl, FormDescription, FormMessage } from "@/components/ui/form";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

type Employee = { id: number; fullName: string; employeeCode: string; mobile: string; photoPath?: string; location?: { name: string }; department?: { name: string }; designation?: { name: string } };
type AuditEvent = { id: number; action: string; details: string; createdAt: string; actorId: number };
type Installment = {
  number: number;
  dueDate: string;
  due: number;
  paid: number;
  remaining: number;
  status: string;
  principal?: number;
  interest?: number;
};
type Loan = {
  id: number;
  reference: string;
  status: string;
  principal: string;
  category: string;
  purpose: string;
  tenure: number;
  applicationDate: string;
  disbursementDate: string | null;
  firstRepaymentDate: string;
  remarks: string | null;
  employee: Employee;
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
  events?: AuditEvent[];
  summary: {
    outstanding: number;
    totalRepaid: number;
    pendingInstallments: number;
    overdueInstallments: number;
    nextRepaymentDate: string | null;
    installments: Installment[];
  };
  repayments: { id: number; amount: string; paymentDate: string; reference: string; reversedAt: string | null; remarks?: string }[];
};

type Location = { id: number; code: string; name: string };

const money = (value: number | string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(value) / 100);

const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(),
  );

const LOAN_CATEGORIES = [
  "PERSONAL",
  "MEDICAL",
  "EMERGENCY",
  "EDUCATION",
  "HOUSE_REPAIR",
  "FESTIVAL_ADVANCE",
  "SALARY_ADVANCE",
  "VEHICLE",
  "OTHER",
] as const;

const INTEREST_METHODS = ["ZERO_INTEREST", "FLAT", "REDUCING"] as const;

const loanFormSchema = z.object({
  category: z.enum(LOAN_CATEGORIES),
  purpose: z.string().min(3).max(2000),
  amount: z.number().positive().max(1000000000, "Amount must be between 1 and 10,000,000"),
  tenure: z.number().int().min(1).max(600),
  applicationDate: z.string().min(1, "Required"),
  firstDate: z.string().min(1, "Required"),
  interestRate: z.number().min(0).max(100),
  interestMethod: z.enum(INTEREST_METHODS),
  guarantorEmployeeId: z.number().int().positive().optional(),
  guarantorName: z.string().max(120).optional(),
  guarantorMobile: z.string().max(20).optional(),
  guarantorRelationship: z.string().max(80).optional(),
  guarantorDepartment: z.string().max(80).optional(),
  guarantorDesignation: z.string().max(80).optional(),
  guarantorLocation: z.string().max(80).optional(),
  remarks: z.string().max(2000).optional(),
});

type LoanFormData = {
  category: "PERSONAL" | "MEDICAL" | "EMERGENCY" | "EDUCATION" | "HOUSE_REPAIR" | "FESTIVAL_ADVANCE" | "SALARY_ADVANCE" | "VEHICLE" | "OTHER";
  purpose: string;
  amount: number;
  tenure: number;
  applicationDate: string;
  firstDate: string;
  interestRate: number;
  interestMethod: "ZERO_INTEREST" | "FLAT" | "REDUCING";
  guarantorEmployeeId?: number;
  guarantorName?: string;
  guarantorMobile?: string;
  guarantorRelationship?: string;
  guarantorDepartment?: string;
  guarantorDesignation?: string;
  guarantorLocation?: string;
  remarks?: string;
};

export function LoanManager({ permissions }: { permissions: string[] }) {
  const [revision, setRevision] = useState(0);
  const [rows, setRows] = useState<Loan[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [selected, setSelected] = useState<Loan | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [locations, setLocations] = useState<Location[]>([]);

  // Edit modals state
  const [editAppOpen, setEditAppOpen] = useState(false);
  const [editDisburseOpen, setEditDisburseOpen] = useState(false);
  const [editScheduleOpen, setEditScheduleOpen] = useState(false);
  const [adjustPaymentOpen, setAdjustPaymentOpen] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState<{ id: number; amount: string; paymentDate: string; reference: string } | null>(null);
  const [selectedInstallment, setSelectedInstallment] = useState<Installment | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const [employee, setEmployee] = useState<PickedEmployee | null>(null);
  const [repayRef, setRepayRef] = useState<string>("");

  // Loan form
  const loanForm = useForm<LoanFormData>({
    resolver: zodResolver(loanFormSchema),
    defaultValues: {
      category: "PERSONAL",
      purpose: "",
      amount: 0,
      tenure: 12,
      applicationDate: today(),
      firstDate: today(),
      interestRate: 0,
      interestMethod: "ZERO_INTEREST",
      guarantorEmployeeId: undefined,
      guarantorName: "",
      guarantorMobile: "",
      guarantorRelationship: "",
      guarantorDepartment: "",
      guarantorDesignation: "",
      guarantorLocation: "",
      remarks: "",
    },
  });

  const allowed = (key: string) => permissions.includes(key);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ q, status, page: String(page) });
      if (locationFilter) params.set("locationId", locationFilter);
      const r = await fetch(`/api/loans?${params.toString()}`);
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      setRows(data.loans);
      setTotal(data.total);
      setSelected((old) => (old ? data.loans.find((l: Loan) => l.id === old.id) ?? null : null));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [q, status, page, locationFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  // Load locations for filter
  useEffect(() => {
    // Scoped to the user's locations; needs no master-data permission.
    const ctrl = new AbortController();
    fetch("/api/locations?active=true", { signal: ctrl.signal, headers: { "x-requested-with": "bsc-hrms" } })
      .then((r) => (r.ok ? r.json() : { locations: [] }))
      .then((data: { locations?: Location[] }) => setLocations(Array.isArray(data.locations) ? data.locations : []))
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const r = await fetch("/api/loans", {
        method: "POST",
        headers: { "content-type": "application/json", "x-requested-with": "bsc-hrms" },
        body: JSON.stringify(body),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      toast.success("Loan operation recorded successfully");
      setRevision((r) => r + 1);
      await load();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function onCreateLoan(data: LoanFormData) {
    if (!employee) {
      toast.error("Please select an employee first");
      return;
    }
    const body = {
      ...data,
      action: "CREATE",
      employeeId: employee.id,
    };
    const ok = await send(body);
    if (ok) {
      loanForm.reset({
        category: "PERSONAL",
        purpose: "",
        amount: 0,
        tenure: 12,
        applicationDate: today(),
        firstDate: today(),
        interestRate: 0,
        interestMethod: "ZERO_INTEREST",
        guarantorEmployeeId: undefined,
        guarantorName: "",
        guarantorMobile: "",
        guarantorRelationship: "",
        guarantorDepartment: "",
        guarantorDesignation: "",
        guarantorLocation: "",
        remarks: "",
      });
      setEmployee(null);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="page-title">Loan Management</h1>
        <p className="text-sm text-slate-500">
          Enterprise loan portfolio, approval workflows, schedule management, and audited repayments
        </p>
      </header>

      <LoanAnalyticsPanel
        query={new URLSearchParams({ q, locationId: locationFilter }).toString()}
        revision={revision}
        activeStatus={status}
        onFilterStatus={(next) => {
          setStatus(next);
          setPage(1);
        }}
      />

      {error && (
        <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-red-700">
          {error}
        </p>
      )}

      {/* Filters */}
      <div className="card flex flex-wrap gap-3 p-4">
        <input
          aria-label="Search loans"
          placeholder="Employee ID, name or mobile"
          className="rounded border p-2 flex-1 min-w-[200px]"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        <Select value={status || "ALL"} onValueChange={(v) => { setStatus(v === "ALL" ? "" : v); setPage(1); }}>
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            {["PENDING", "APPROVED", "ACTIVE", "CLOSED", "REJECTED"].map((s) => (
              <SelectItem key={s} value={s}>{s}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={locationFilter || "ALL"} onValueChange={(v) => { setLocationFilter(v === "ALL" ? "" : v); setPage(1); }}>
          <SelectTrigger className="w-[160px]">
            <SelectValue placeholder="All Locations" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Locations</SelectItem>
            {locations.map((loc) => (
              <SelectItem key={loc.id} value={String(loc.id)}>{loc.name} ({loc.code})</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      {(allowed("loans.export") || allowed("loans.repay")) && (
        <LoanExcel
          permissions={permissions}
          query={new URLSearchParams({ q, status }).toString()}
          onSaved={() => {
            setRevision((r) => r + 1);
            void load();
          }}
        />
      )}

      {allowed("loans.repay") && (
        <BulkRecovery
          onSaved={() => {
            setRevision((r) => r + 1);
            void load();
          }}
        />
      )}

      {/* The register API requires loans.export; don't offer it to anyone else. */}
      {allowed("loans.export") && (
        <MasterLoanRegisterTable
          title="BSC Textiles — Master Loan Register, Outstanding & Clearance Report (29 Columns)"
          refreshKey={revision}
        />
      )}

      {/* Add New Loan Application */}
      {allowed("loans.create") && (
        <Form {...loanForm}>
          <form onSubmit={loanForm.handleSubmit(onCreateLoan)} className="card p-5 border border-brand-200 shadow-xs space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-brand-900 text-base">+ Add New Loan Application</h2>
            </div>

            {/* Step 1: Employee Details */}
            <fieldset className="border-t pt-6 space-y-4">
              <legend className="font-semibold text-slate-800">Step 1: Employee Details</legend>
              <FormField
                control={loanForm.control}
                name="category"
                render={() => (
                  <FormItem>
                    <FormLabel>Employee <span className="text-rose-500">*</span></FormLabel>
                    <FormControl>
                      <EmployeePicker
                        selectedId={employee?.id ?? null}
                        selectedDisplay={employee ? `${employee.fullName} (${employee.employeeCode})` : null}
                        onSelect={setEmployee}
                        label=""
                        placeholder="Search employee by name, ID (e.g. BSC-DVG-0001), or mobile..."
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </fieldset>

            {/* Step 2: Loan Details */}
            <fieldset className="border-t pt-6 space-y-4">
              <legend className="font-semibold text-slate-800">Step 2: Loan Details</legend>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <FormField
                  control={loanForm.control}
                  name="category"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Loan Category <span className="text-rose-500">*</span></FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select category" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {LOAN_CATEGORIES.map((c) => (
                            <SelectItem key={c} value={c}>{c.replace(/_/g, " ")}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="purpose"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Purpose of Loan <span className="text-rose-500">*</span></FormLabel>
                      <FormControl>
                        <textarea {...field} className="block w-full rounded border p-2 mt-1" rows={2} placeholder="e.g. Medical emergency or household repair" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="amount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Loan Amount (₹) <span className="text-rose-500">*</span></FormLabel>
                      <FormControl>
                        <Input {...field} type="number" step="0.01" min="1" placeholder="e.g. 50000" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="tenure"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Tenure in Months <span className="text-rose-500">*</span></FormLabel>
                      <FormControl>
                        <Input {...field} type="number" min="1" max="600" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="interestRate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Interest Rate (% per annum)</FormLabel>
                      <FormControl>
                        <Input {...field} type="number" step="0.01" min="0" max="100" placeholder="0" />
                      </FormControl>
                      <FormDescription>Enter 0 for zero-interest loans</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="interestMethod"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Interest Calculation Method</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select method" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="ZERO_INTEREST">Zero Interest (Equal Principal)</SelectItem>
                          <SelectItem value="FLAT">Flat Rate</SelectItem>
                          <SelectItem value="REDUCING">Reducing Balance</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {/* EMI Calculation Preview */}
              <div className="rounded-lg bg-blue-50/70 border border-blue-200 p-4 text-sm">
                <div className="font-semibold text-blue-900 mb-2">Automatic EMI Calculation Preview:</div>
                <div className="grid gap-2 sm:grid-cols-4 text-xs">
                  <div>
                    <span className="text-blue-700">Monthly EMI:</span>
                    <span className="font-bold ml-2">
                      {(() => {
                        const amt = Number(loanForm.watch("amount")) || 0;
                        const rate = Number(loanForm.watch("interestRate")) || 0;
                        const tenure = Number(loanForm.watch("tenure")) || 0;
                        const method = loanForm.watch("interestMethod") as "ZERO_INTEREST" | "FLAT" | "REDUCING" || "ZERO_INTEREST";
                        if (amt > 0 && tenure > 0) {
                          if (method === "ZERO_INTEREST" || rate === 0) {
                            return money(Math.round((amt * 100) / tenure));
                          }
                          if (method === "FLAT") {
                            const monthlyInterest = Math.round((amt * 100 * rate) / 1200);
                            return money(Math.round((amt * 100) / tenure) + monthlyInterest);
                          }
                          const monthlyRate = rate / 1200;
                          const emi = Math.round(amt * 100 * monthlyRate / (1 - Math.pow(1 + monthlyRate, -tenure)));
                          return money(emi);
                        }
                        return "Enter loan details";
                      })()}
                    </span>
                  </div>
                  <div>
                    <span className="text-blue-700">Total Interest:</span>
                    <span className="font-bold ml-2">
                      {(() => {
                        const amt = Number(loanForm.watch("amount")) || 0;
                        const rate = Number(loanForm.watch("interestRate")) || 0;
                        const tenure = Number(loanForm.watch("tenure")) || 0;
                        const method = loanForm.watch("interestMethod") as "ZERO_INTEREST" | "FLAT" | "REDUCING" || "ZERO_INTEREST";
                        if (amt > 0 && tenure > 0 && rate > 0) {
                          if (method === "FLAT") {
                            return money(Math.round((amt * 100 * rate * tenure) / 1200));
                          }
                          const monthlyRate = rate / 1200;
                          const emi = Math.round(amt * 100 * monthlyRate / (1 - Math.pow(1 + monthlyRate, -tenure)));
                          return money(emi * tenure - amt * 100);
                        }
                        return "₹0";
                      })()}
                    </span>
                  </div>
                  <div>
                    <span className="text-blue-700">Total Repayment:</span>
                    <span className="font-bold ml-2">
                      {(() => {
                        const amt = Number(loanForm.watch("amount")) || 0;
                        const rate = Number(loanForm.watch("interestRate")) || 0;
                        const tenure = Number(loanForm.watch("tenure")) || 0;
                        const method = loanForm.watch("interestMethod") as "ZERO_INTEREST" | "FLAT" | "REDUCING" || "ZERO_INTEREST";
                        if (amt > 0 && tenure > 0) {
                          if (method === "ZERO_INTEREST" || rate === 0) {
                            return money(amt * 100);
                          }
                          if (method === "FLAT") {
                            const interest = Math.round((amt * 100 * rate * tenure) / 1200);
                            return money(amt * 100 + interest);
                          }
                          const monthlyRate = rate / 1200;
                          const emi = Math.round(amt * 100 * monthlyRate / (1 - Math.pow(1 + monthlyRate, -tenure)));
                          return money(emi * tenure);
                        }
                        return "₹0";
                      })()}
                    </span>
                  </div>
                  <div>
                    <span className="text-blue-700">Expected Completion:</span>
                    <span className="font-bold ml-2">
                      {(() => {
                        const firstDate = loanForm.watch("firstDate");
                        const tenure = Number(loanForm.watch("tenure")) || 0;
                        if (firstDate && tenure > 0) {
                          const date = new Date(firstDate + "T00:00:00.000Z");
                          date.setMonth(date.getMonth() + tenure - 1);
                          return date.toISOString().slice(0, 10);
                        }
                        return "—";
                      })()}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={loanForm.control}
                  name="applicationDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Application Date <span className="text-rose-500">*</span></FormLabel>
                      <FormControl>
                        <Input {...field} type="date" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="firstDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>First Repayment Date <span className="text-rose-500">*</span></FormLabel>
                      <FormControl>
                        <Input {...field} type="date" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </fieldset>

            {/* Step 3: Guarantor Details */}
            <fieldset className="border-t pt-6 space-y-4">
              <legend className="font-semibold text-slate-800">Step 3: Guarantor / Surety Details (Optional)</legend>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <FormField
                  control={loanForm.control}
                  name="guarantorEmployeeId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Guarantor Employee ID</FormLabel>
                      <FormControl>
                        <EmployeePicker
                          selectedId={field.value ?? null}
                          selectedDisplay={field.value ? undefined : null}
                          onSelect={(emp) => field.onChange(emp?.id ?? undefined)}
                          label=""
                          placeholder="Search guarantor employee..."
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="guarantorName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Guarantor Name</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Guarantor full name" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="guarantorMobile"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Guarantor Mobile</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Mobile number" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="guarantorRelationship"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Relationship with Borrower</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="e.g. Spouse, Father, Colleague" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="guarantorDepartment"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Guarantor Department</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Department" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="guarantorDesignation"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Guarantor Designation</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Designation" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="guarantorLocation"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Guarantor Location</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="Location" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </fieldset>

            {/* Step 4: Remarks */}
            <fieldset className="border-t pt-6 space-y-4">
              <legend className="font-semibold text-slate-800">Step 4: Remarks / Notes</legend>
              <FormField
                control={loanForm.control}
                name="remarks"
                render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <textarea {...field} className="block w-full rounded border p-2 mt-1" rows={3} placeholder="Additional context, sanction conditions, or special instructions..." />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </fieldset>

            <div className="flex justify-end border-t pt-4">
              <Button type="submit" disabled={busy} className="rounded-lg bg-brand-700 px-6 py-2.5 text-white font-semibold hover:bg-brand-800 shadow-sm transition disabled:opacity-50">
                Submit Application (Pending Approval)
              </Button>
            </div>
          </form>
        </Form>
      )}

      {/* Loans Table */}
      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="bg-slate-50 border-b">
              {[
                "Employee",
                "Employee ID",
                "Category",
                "Principal ₹",
                "Repaid ₹",
                "Outstanding ₹",
                "Next Due",
                "Status",
                "Actions",
              ].map((h) => (
                <th className="p-3 font-semibold text-slate-700 whitespace-nowrap" key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id} className="border-t hover:bg-slate-50/50">
                <td className="p-3 font-semibold text-slate-900 whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    {l.employee.photoPath && (
                      <img src={`/api/employees/${l.employee.id}/photo?size=96`} alt="" loading="lazy" className="h-8 w-8 rounded-full object-cover" />
                    )}
                    <span>{l.employee.fullName}</span>
                  </div>
                </td>
                <td className="p-3 font-mono font-bold text-brand-900 whitespace-nowrap">
                  {l.employee.employeeCode}
                </td>
                <td className="p-3 text-xs font-medium text-slate-600 whitespace-nowrap">
                  {l.category}
                </td>
                <td className="p-3 font-semibold text-slate-900 whitespace-nowrap">
                  {money(l.principal)}
                </td>
                <td className="p-3 text-emerald-700 font-medium whitespace-nowrap">
                  {money(l.summary.totalRepaid)}
                </td>
                <td className="p-3 font-bold text-rose-700 whitespace-nowrap">
                  {money(l.summary.outstanding)}
                </td>
                <td className="p-3 text-xs text-slate-600 whitespace-nowrap">
                  {l.summary.nextRepaymentDate ? l.summary.nextRepaymentDate.slice(0, 10) : "—"}
                </td>
                <td className="p-3 whitespace-nowrap">
                  <span
                    className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-bold ${
                      l.status === "ACTIVE"
                        ? "bg-emerald-100 text-emerald-800"
                        : l.status === "APPROVED"
                        ? "bg-blue-100 text-blue-800"
                        : l.status === "CLOSED"
                        ? "bg-slate-100 text-slate-700"
                        : l.status === "PENDING"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    {l.status}
                  </span>
                </td>
                <td className="p-3 whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelected(l);
                        setRepayRef(`PAY-${today().replace(/-/g, "")}-${String(Math.floor(Math.random() * 9000 + 1000))}`);
                      }}
                    >
                      Manage
                    </Button>
                    <Link
                      href={`/dashboard/loan-documents?employeeId=${l.employee.id}&loanId=${l.id}`}
                      className="rounded border border-indigo-200 bg-indigo-50/60 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 transition"
                    >
                      Attach Doc
                    </Link>
                    {l.status === "PENDING" && allowed("loans.approve") && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-emerald-700 border-emerald-300 hover:bg-emerald-50"
                          onClick={() => {
                            if (window.confirm(`Approve loan for ${l.employee.fullName}?`)) {
                              void send({
                                action: "APPROVE",
                                loanId: l.id,
                                date: today(),
                                remarks: "Approved via quick action",
                              });
                            }
                          }}
                        >
                          Approve
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-rose-700 border-rose-300 hover:bg-rose-50"
                          onClick={() => {
                            const rem = window.prompt(`Enter rejection remarks for ${l.employee.fullName}:`);
                            if (rem?.trim()) {
                              void send({
                                action: "REJECT",
                                loanId: l.id,
                                date: today(),
                                remarks: rem.trim(),
                              });
                            }
                          }}
                        >
                          Reject
                        </Button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading ? (
          <p className="p-4 text-slate-500">Loading loans…</p>
        ) : rows.length === 0 ? (
          <p className="p-4 text-slate-500">No matching loans found.</p>
        ) : null}
      </div>

      <div className="flex items-center justify-between">
        <Button variant="outline" size="sm" disabled={page === 1 || loading} onClick={() => setPage((p) => p - 1)}>
          Previous
        </Button>
        <span className="text-xs text-slate-600 font-medium">
          Page {page} · {total} total loans
        </span>
        <Button variant="outline" size="sm" disabled={page * 25 >= total || loading} onClick={() => setPage((p) => p + 1)}>
          Next
        </Button>
      </div>

      {/* Selected Loan Detailed Management */}
      {selected && (
        <section className="card space-y-5 p-6 border-2 border-brand-100">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                {selected.employee.fullName} — <span className="font-mono text-brand-700">{selected.reference}</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Category: <b>{selected.category}</b> · Purpose: {selected.purpose} · Application Date: {selected.applicationDate.slice(0, 10)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {allowed("loans.edit") && ["PENDING", "APPROVED"].includes(selected.status) && (
                <Button size="sm" variant="outline" onClick={() => setEditAppOpen(true)}>
                  Edit Application
                </Button>
              )}
              {allowed("loans.approve") && ["APPROVED", "ACTIVE"].includes(selected.status) && (
                <Button size="sm" variant="outline" onClick={() => setEditDisburseOpen(true)}>
                  Edit Disbursement
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => setHistoryOpen(true)}>
                Audit History
              </Button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4 bg-slate-50 p-4 rounded-xl text-center">
            <div>
              <div className="text-xs text-slate-500 uppercase font-semibold">Principal</div>
              <div className="text-lg font-bold text-slate-900">{money(selected.principal)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500 uppercase font-semibold">Total Repaid</div>
              <div className="text-lg font-bold text-emerald-700">{money(selected.summary.totalRepaid)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500 uppercase font-semibold">Outstanding</div>
              <div className="text-lg font-bold text-rose-700">{money(selected.summary.outstanding)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500 uppercase font-semibold">Next Installment Due</div>
              <div className="text-lg font-bold text-slate-800">{selected.summary.nextRepaymentDate ?? "None"}</div>
            </div>
          </div>

          {/* Interest & Guarantor Info */}
          {selected.interestRate !== undefined && selected.interestRate !== "0" && (
            <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-4 text-sm">
              <div className="flex flex-wrap gap-4 text-xs font-medium">
                <span className="text-amber-900">Interest Rate: <b>{Number(selected.interestRate).toFixed(2)}%</b></span>
                <span className="text-amber-900">Method: <b>{selected.interestMethod}</b></span>
                <span className="text-amber-900">Total Interest: <b>{money(selected.totalInterest || 0)}</b></span>
                <span className="text-amber-900">Total Repayment: <b>{money(selected.totalRepayment || 0)}</b></span>
                <span className="text-amber-900">Expected Completion: <b>{selected.expectedCompletionDate || "—"}</b></span>
              </div>
            </div>
          )}

          {selected.guarantorName && (
            <div className="bg-blue-50/70 border border-blue-200 rounded-lg p-4 text-sm">
              <div className="font-semibold text-blue-900 mb-2">Guarantor Details</div>
              <div className="flex flex-wrap gap-4 text-xs">
                <span>Name: <b>{selected.guarantorName}</b></span>
                {selected.guarantorEmployeeId && <span>Emp ID: <b>{selected.guarantorEmployeeId}</b></span>}
                {selected.guarantorMobile && <span>Mobile: <b>{selected.guarantorMobile}</b></span>}
                {selected.guarantorRelationship && <span>Relation: <b>{selected.guarantorRelationship}</b></span>}
                {selected.guarantorDepartment && <span>Dept: <b>{selected.guarantorDepartment}</b></span>}
                {selected.guarantorDesignation && <span>Desig: <b>{selected.guarantorDesignation}</b></span>}
                {selected.guarantorLocation && <span>Location: <b>{selected.guarantorLocation}</b></span>}
                <span>Confirmed: <b>{selected.guarantorConfirmed ? "Yes" : "No"}</b></span>
              </div>
            </div>
          )}

          {/* Workflow Transitions */}
          {allowed("loans.approve") && ["PENDING", "APPROVED"].includes(selected.status) && (
            <form
              className="flex flex-wrap items-center gap-3 bg-blue-50/50 p-4 rounded-lg border border-blue-100"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                void send({ ...Object.fromEntries(f), loanId: selected.id });
              }}
            >
              <span className="text-xs font-bold uppercase text-slate-600">Workflow Action:</span>
              <Select name="action" defaultValue={selected.status === "PENDING" ? "APPROVE" : "DISBURSE"}>
                <SelectTrigger className="w-auto">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(selected.status === "PENDING" ? ["APPROVE", "REJECT"] : ["DISBURSE"]).map((a) => (
                    <SelectItem key={a} value={a}>{a}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input name="date" type="date" required defaultValue={today()} className="w-auto" />
              <Input name="remarks" required placeholder="Mandatory approval / disbursement remarks" className="flex-1 min-w-[200px]" />
              <Button type="submit" disabled={busy} className="rounded bg-brand-800 px-4 py-2 text-white font-medium hover:bg-brand-900 text-sm">
                Confirm Action
              </Button>
            </form>
          )}

          {/* Repayment Recording */}
          {allowed("loans.repay") && selected.status === "ACTIVE" && (
            <div className="bg-emerald-50/70 p-4 rounded-xl border border-emerald-200 space-y-3">
              <div className="flex flex-wrap justify-between items-center text-xs">
                <span className="font-bold uppercase text-emerald-900 tracking-wide">
                  Record Repayment for {selected.employee.fullName} ({selected.employee.employeeCode})
                </span>
                <span className="font-medium text-emerald-800">
                  Current Outstanding: <b>{money(selected.summary.outstanding)}</b>
                </span>
              </div>
              <form
                className="flex flex-wrap items-center gap-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const f = new FormData(form);
                  const amt = Number(f.get("amount"));
                  if (amt > selected.summary.outstanding / 100) {
                    toast.error(`Repayment cannot exceed outstanding balance of ${money(selected.summary.outstanding)}`);
                    return;
                  }
                  if (await send({ ...Object.fromEntries(f), loanId: selected.id, action: "REPAY" })) {
                    form.reset();
                    setRepayRef(`PAY-${today().replace(/-/g, "")}-${String(Math.floor(Math.random() * 9000 + 1000))}`);
                  }
                }}
              >
                <div>
                  <Label className="block text-[11px] font-semibold text-emerald-900 mb-0.5">Amount (₹)</Label>
                  <Input
                    required
                    name="amount"
                    type="number"
                    min="1"
                    max={selected.summary.outstanding / 100}
                    step="0.01"
                    placeholder="Amount ₹"
                    className="rounded border border-emerald-300 p-2 text-sm w-36 font-semibold"
                  />
                </div>
                <div>
                  <Label className="block text-[11px] font-semibold text-emerald-900 mb-0.5">Payment Date</Label>
                  <Input required name="date" type="date" defaultValue={today()} className="rounded border border-emerald-300 p-2 text-sm" />
                </div>
                <div className="flex-1 min-w-[200px]">
                  <Label className="block text-[11px] font-semibold text-emerald-900 mb-0.5">Payment Reference</Label>
                  <Input
                    required
                    name="reference"
                    maxLength={100}
                    value={repayRef}
                    onChange={(e) => setRepayRef(e.target.value)}
                    placeholder="e.g. PAY-20261201-1001"
                    className="rounded border border-emerald-300 p-2 text-sm w-full font-mono text-xs"
                  />
                </div>
                <div className="pt-4">
                  <Button type="submit" disabled={busy} className="rounded-lg bg-emerald-700 px-5 py-2 text-white font-semibold hover:bg-emerald-800 text-sm shadow-xs transition">
                    Save Repayment
                  </Button>
                </div>
              </form>
            </div>
          )}

          {/* Repayment Schedule */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-bold text-slate-800 text-sm">Repayment Schedule ({selected.summary.installments.length} installments)</h3>
            </div>
            <div className="overflow-x-auto border rounded-lg">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-100 border-b">
                    {["#", "Due Date", "Principal (₹)", "Interest (₹)", "EMI Due (₹)", "Paid (₹)", "Remaining (₹)", "Status", "Action"].map((h) => (
                      <th className="p-2.5 font-semibold text-slate-700" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {selected.summary.installments.map((i) => (
                    <tr key={i.number} className="border-t hover:bg-slate-50/50">
                      <td className="p-2.5 font-mono">{i.number}</td>
                      <td className="p-2.5 font-medium">{i.dueDate}</td>
                      <td className="p-2.5">{money(i.principal || 0)}</td>
                      <td className="p-2.5">{money(i.interest || 0)}</td>
                      <td className="p-2.5">{money(i.due)}</td>
                      <td className="p-2.5 text-emerald-700">{money(i.paid)}</td>
                      <td className="p-2.5 font-bold">{money(i.remaining)}</td>
                      <td className="p-2.5">
                        <span className={`px-1.5 py-0.5 rounded font-bold ${i.status === "PAID" ? "bg-emerald-100 text-emerald-800" : i.status === "PARTIAL" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}>
                          {i.status}
                        </span>
                      </td>
                      <td className="p-2.5">
                        {allowed("loans.edit") && i.paid === 0 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-brand-700 hover:underline font-semibold p-0"
                            onClick={() => {
                              setSelectedInstallment(i);
                              setEditScheduleOpen(true);
                            }}
                          >
                            Edit Date
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Repayments History */}
          <div>
            <h3 className="font-bold text-slate-800 text-sm mb-2">Repayment Transactions History</h3>
            {selected.repayments.length === 0 ? (
              <p className="text-xs text-slate-500 italic">No repayments recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {selected.repayments.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border rounded-lg p-3 bg-white text-xs">
                    <div>
                      <span className="font-bold">{p.paymentDate.slice(0, 10)}</span> · Ref:{" "}
                      <span className="font-mono font-medium">{p.reference}</span> · Amount:{" "}
                      <span className="font-bold text-emerald-800">{money(p.amount)}</span>
                      {p.reversedAt && <span className="ml-2 text-rose-700 font-bold">(REVERSED)</span>}
                    </div>
                    {!p.reversedAt && (
                      <div className="flex items-center gap-2">
                        {allowed("loans.reverse") && (
                          <>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-amber-800 hover:underline font-medium p-0"
                              onClick={() => {
                                setSelectedPayment(p);
                                setAdjustPaymentOpen(true);
                              }}
                            >
                              Correct / Adjust
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={busy}
                              className="text-rose-700 hover:underline font-medium p-0"
                              onClick={() => {
                                const reason = window.prompt("Reason for repayment reversal:");
                                if (reason?.trim() && window.confirm("Reverse this repayment? Transaction will be recorded in audit log.")) {
                                  void send({ action: "REVERSE", loanId: selected.id, repaymentId: p.id, reason });
                                }
                              }}
                            >
                              Reverse
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Modal: Edit Loan Application */}
      {selected && (
        <Dialog open={editAppOpen} onOpenChange={setEditAppOpen}>
          <DialogContent title={`Edit Application — ${selected.reference}`} className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <form onSubmit={async (e) => {
              e.preventDefault();
              const data = loanForm.getValues();
              const ok = await send({
                action: "EDIT_APPLICATION",
                loanId: selected.id,
                ...data,
              });
              if (ok) setEditAppOpen(false);
            }} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={loanForm.control}
                  name="category"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Category</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {LOAN_CATEGORIES.map((c) => (
                            <SelectItem key={c} value={c}>{c.replace(/_/g, " ")}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="amount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Principal Amount (₹)</FormLabel>
                      <FormControl>
                        <Input {...field} type="number" step="0.01" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="tenure"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Tenure (Months)</FormLabel>
                      <FormControl>
                        <Input {...field} type="number" min="1" max="600" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="applicationDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Application Date</FormLabel>
                      <FormControl>
                        <Input {...field} type="date" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="firstDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>First Repayment Date</FormLabel>
                      <FormControl>
                        <Input {...field} type="date" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="interestRate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Interest Rate (% per annum)</FormLabel>
                      <FormControl>
                        <Input {...field} type="number" step="0.01" min="0" max="100" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="interestMethod"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Interest Calculation Method</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="ZERO_INTEREST">Zero Interest (Equal Principal)</SelectItem>
                          <SelectItem value="FLAT">Flat Rate</SelectItem>
                          <SelectItem value="REDUCING">Reducing Balance</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="purpose"
                  render={({ field }) => (
                    <FormItem className="sm:col-span-2">
                      <FormLabel>Purpose</FormLabel>
                      <FormControl>
                        <textarea {...field} className="block w-full rounded border p-2 mt-1" rows={2} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loanForm.control}
                  name="remarks"
                  render={({ field }) => (
                    <FormItem className="sm:col-span-2">
                      <FormLabel>Remarks / Revision Reason</FormLabel>
                      <FormControl>
                        <textarea {...field} placeholder="Reason for editing application details..." className="block w-full rounded border p-2 mt-1" rows={2} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <div className="flex justify-end gap-2 border-t pt-3">
                <Button variant="outline" type="button" onClick={() => setEditAppOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Save Changes
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Modal: Edit Disbursement Details */}
      {selected && (
        <Dialog open={editDisburseOpen} onOpenChange={setEditDisburseOpen}>
          <DialogContent title={`Edit Disbursement — ${selected.reference}`} className="max-w-md">
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const ok = await send({
                  action: "EDIT_DISBURSEMENT",
                  loanId: selected.id,
                  disbursementDate: f.get("disbursementDate"),
                  remarks: f.get("remarks"),
                });
                if (ok) setEditDisburseOpen(false);
              }}
            >
              <FormItem>
                <FormLabel>Disbursement Date</FormLabel>
                <FormControl>
                  <Input name="disbursementDate" type="date" defaultValue={selected.disbursementDate ? selected.disbursementDate.slice(0, 10) : today()} required />
                </FormControl>
              </FormItem>
              <FormItem>
                <FormLabel>Remarks</FormLabel>
                <FormControl>
                  <textarea name="remarks" defaultValue={selected.remarks ?? ""} placeholder="Disbursement notes or reference..." className="block w-full rounded border p-2 mt-1" rows={3} />
                </FormControl>
              </FormItem>
              <div className="flex justify-end gap-2 border-t pt-3">
                <Button variant="outline" type="button" onClick={() => setEditDisburseOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Save Disbursement
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Modal: Edit Installment Due Date */}
      {selected && selectedInstallment && (
        <Dialog open={editScheduleOpen} onOpenChange={setEditScheduleOpen}>
          <DialogContent title={`Reschedule Installment #${selectedInstallment.number}`} className="max-w-sm">
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const ok = await send({
                  action: "UPDATE_SCHEDULE",
                  loanId: selected.id,
                  installments: [{ number: selectedInstallment.number, dueDate: f.get("dueDate") }],
                  remarks: f.get("remarks"),
                });
                if (ok) setEditScheduleOpen(false);
              }}
            >
              <FormItem>
                <FormLabel>New Due Date</FormLabel>
                <FormControl>
                  <Input name="dueDate" type="date" defaultValue={selectedInstallment.dueDate} required />
                </FormControl>
              </FormItem>
              <FormItem>
                <FormLabel>Remarks / Reschedule Reason</FormLabel>
                <FormControl>
                  <Input name="remarks" placeholder="Reason for moving due date" />
                </FormControl>
              </FormItem>
              <div className="flex justify-end gap-2 border-t pt-3">
                <Button variant="outline" type="button" onClick={() => setEditScheduleOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Update Due Date
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Modal: Correct / Adjust Repayment */}
      {selected && selectedPayment && (
        <Dialog open={adjustPaymentOpen} onOpenChange={setAdjustPaymentOpen}>
          <DialogContent title={`Audited Correction — ${selectedPayment.reference}`} className="max-w-md">
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const ok = await send({
                  action: "ADJUST_REPAYMENT",
                  loanId: selected.id,
                  repaymentId: selectedPayment.id,
                  newAmount: Number(f.get("newAmount")),
                  newDate: f.get("newDate"),
                  reason: f.get("reason"),
                });
                if (ok) setAdjustPaymentOpen(false);
              }}
            >
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 p-2.5 rounded">
                This operation reverses original transaction <b>{selectedPayment.reference}</b> and posts a new corrected entry in the immutable audit trail.
              </p>
              <FormItem>
                <FormLabel>Corrected Amount (₹)</FormLabel>
                <FormControl>
                  <Input name="newAmount" type="number" step="0.01" defaultValue={Number(selectedPayment.amount) / 100} required />
                </FormControl>
              </FormItem>
              <FormItem>
                <FormLabel>Corrected Date</FormLabel>
                <FormControl>
                  <Input name="newDate" type="date" defaultValue={selectedPayment.paymentDate.slice(0, 10)} required />
                </FormControl>
              </FormItem>
              <FormItem>
                <FormLabel>Mandatory Correction Reason</FormLabel>
                <FormControl>
                  <textarea name="reason" required placeholder="Audit justification for financial adjustment..." className="block w-full rounded border p-2 mt-1" rows={3} />
                </FormControl>
              </FormItem>
              <div className="flex justify-end gap-2 border-t pt-3">
                <Button variant="outline" type="button" onClick={() => setAdjustPaymentOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Post Correction
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Modal: Full Audit History */}
      {selected && (
        <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
          <DialogContent title={`Complete Audit History — ${selected.reference}`} className="max-w-2xl max-h-[80vh] overflow-y-auto">
            <div className="space-y-3">
              {(!selected.events || selected.events.length === 0) ? (
                <p className="text-sm text-slate-500 italic">No audit records logged yet.</p>
              ) : (
                selected.events.map((ev) => (
                  <div key={ev.id} className="border-l-4 border-brand-700 bg-slate-50 p-3 rounded-r text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-brand-900 uppercase">{ev.action}</span>
                      <span className="text-slate-400 font-mono">{new Date(ev.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</span>
                    </div>
                    <pre className="text-[11px] text-slate-700 bg-white p-2 rounded border overflow-x-auto">
                      {JSON.stringify(ev.details, null, 2)}
                    </pre>
                  </div>
                ))
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}