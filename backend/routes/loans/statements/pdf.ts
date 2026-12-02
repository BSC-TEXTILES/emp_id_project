import { z } from "zod";
import { db } from "../../../lib/db";
import { handler, requireApiUser, HttpError } from "../../../lib/http";
import { can } from "../../../lib/auth";
import { employeeWhereFor, assertEmployeeIdInScope } from "../../../lib/scope";
import { calendarDate, generateFullEMISchedule } from "../../../lib/loans/accounting";
import type { DbTypes } from "../../../database/types";
import PDFDocument from "pdfkit";
import { PassThrough } from "stream";
import { tryReadLocal } from "../../../lib/storage";

interface ScheduleItem {
  number: number;
  dueDate: string;
  openingBalance: number;
  principal: number;
  interest: number;
  emiDue: number;
  amountPaid: number;
  paymentDate: string | null;
  paymentReference: string | null;
  closingBalance: number;
  status: string;
}

export const GET = handler(async (req) => {
  const user = await requireApiUser();
  const managed = can(user, "loans.view");
  if (!managed && !can(user, "employee.self_service")) throw new HttpError(403, "Loan access is not permitted");

  const p = req.nextUrl.searchParams;
  const loanId = p.get("loanId");
  const employeeId = p.get("employeeId");
  const consolidated = p.get("consolidated") === "true";

  if (!loanId && !employeeId) throw new HttpError(422, "Either loanId or employeeId is required");

  const employeeWhere: DbTypes.EmployeeWhereInput = employeeWhereFor(user);
  if (!managed) {
    const account = await db.user.findUnique({ where: { id: user.id }, select: { employee: { select: { id: true } } } });
    if (!account?.employee) throw new HttpError(404, "Employee not found");
    employeeWhere.id = account.employee.id;
  }

  let loanWhere: DbTypes.LoanWhereInput = { employee: employeeWhere };
  if (loanId) loanWhere.id = z.coerce.number().int().positive().parse(loanId);
  if (employeeId) {
    const empId = z.coerce.number().int().positive().parse(employeeId);
    await assertEmployeeIdInScope(user, empId);
    loanWhere.employeeId = empId;
  }

  const loans = await db.loan.findMany({
    where: loanWhere,
    include: {
      employee: {
        include: {
          department: true,
          designation: true,
          section: true,
          location: true,
          subsection: true,
        }
      },
      installments: {
        orderBy: { number: "asc" },
        include: { allocations: { where: { repayment: { reversedAt: null } } } }
      },
      repayments: { orderBy: { paymentDate: "asc" } },
      documents: { where: { deletedAt: null }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } },
      events: { orderBy: { createdAt: "desc" } },
    },
    orderBy: { createdAt: "desc" },
  });

  if (loans.length === 0) throw new HttpError(404, "No loans found");

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

  const doc = new PDFDocument({ margin: 40, size: "A4" });
  const stream = new PassThrough();
  doc.pipe(stream);

  // Helper functions
  const money = (val: number | string | bigint) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(val) / 100);
  const fmtDate = (d?: string | null | Date) => d ? new Date(d + (typeof d === "string" ? "T00:00:00.000Z" : "")).toLocaleDateString("en-IN") : "—";

  // Font registration would go here if we had custom fonts
  doc.font("Helvetica");

  for (let loanIndex = 0; loanIndex < loans.length; loanIndex++) {
    const loan = loans[loanIndex];
    if (loanIndex > 0) doc.addPage();

    const emp = loan.employee;
    const schedule = loan.installments.map((row: any) => ({
      number: row.number,
      dueDate: row.dueDate.toISOString().slice(0, 10),
      principal: Number(row.principal),
      interest: Number(row.interest),
      due: Number(row.principal + row.interest)
    }));
    const allocations = loan.installments.flatMap((row: any) =>
      row.allocations.map((a: any) => ({
        installment: row.number,
        principal: Number(a.principal),
        interest: Number(a.interest),
        amount: Number(a.principal + a.interest)
      }))
    );

    // Build installment details with payments
    const fullSchedule: ScheduleItem[] = loan.installments.map((inst: any) => {
      const paidAllocations = inst.allocations.filter((a: any) => !a.repayment?.reversedAt);
      const paidPrincipal = paidAllocations.reduce((n: number, a: any) => n + Number(a.principal), 0);
      const paidInterest = paidAllocations.reduce((n: number, a: any) => n + Number(a.interest), 0);
      const paidAmount = paidPrincipal + paidInterest;
      const paymentDate = paidAllocations.length > 0
        ? paidAllocations[0].repayment?.paymentDate.toISOString().slice(0, 10)
        : null;
      const paymentRef = paidAllocations.length > 0
        ? paidAllocations[0].repayment?.reference
        : null;
      const status = paidAmount >= Number(inst.principal) + Number(inst.interest) ? "PAID"
        : paidAmount > 0 ? "PARTIAL" : "PENDING";

      return {
        number: inst.number,
        dueDate: inst.dueDate.toISOString().slice(0, 10),
        openingBalance: Number(inst.principal) + Number(inst.interest) - paidAmount + paidAmount,
        principal: Number(inst.principal),
        interest: Number(inst.interest),
        emiDue: Number(inst.principal) + Number(inst.interest),
        amountPaid: paidAmount,
        paymentDate,
        paymentReference: paymentRef,
        closingBalance: Math.max(0, Number(inst.principal) + Number(inst.interest) - paidAmount),
        status
      } as ScheduleItem;
    });

    // Calculate running balances
    let runningBalance = Number(loan.principal);
    for (const inst of fullSchedule) {
      inst.openingBalance = runningBalance;
      runningBalance = inst.closingBalance;
    }

    // Header
    doc.fontSize(18).font("Helvetica-Bold").fillColor("#1e3a5f").text("BSC TEXTILES PRIVATE LIMITED", { align: "center" });
    doc.moveDown(0.3);
    doc.fontSize(14).font("Helvetica-Bold").fillColor("#1e3a5f").text("EMPLOYEE LOAN STATEMENT", { align: "center" });
    doc.moveDown(0.5);
    doc.fontSize(9).fillColor("#64748b").text(`Generated: ${new Date().toLocaleString("en-IN")} | Generated By: ${user.name} | Employee ID: ${emp.employeeCode} | Loan: ${loan.reference} | Page ${loanIndex + 1}`, { align: "center" });
    doc.moveDown(1);

    // Horizontal rule
    doc.strokeColor("#1e3a5f").lineWidth(1).moveTo(40, doc.y).lineTo(555, doc.y).stroke();
    doc.moveDown(0.5);

    // Employee photograph, embedded when the stored image can be read.
    const headerBottom = doc.y;
    const photoBytes = emp.photoPath ? await tryReadLocal(emp.photoPath) : null;
    if (photoBytes) {
      try {
        doc.image(photoBytes, 475, headerBottom, { fit: [70, 84] });
        doc.fontSize(7).fillColor("#64748b").text("Employee Photograph", 475, headerBottom + 86, { width: 70, align: "center" });
      } catch {
        // Unsupported or corrupt image: the statement still renders without it.
      }
      doc.y = headerBottom + 100;
    }

    // A. EMPLOYEE PROFILE
    doc.fontSize(12).font("Helvetica-Bold").fillColor("#1e3a5f").text("A. EMPLOYEE PROFILE");
    doc.moveDown(0.3);

    const profileData = [
      ["Employee Name", emp.fullName],
      ["Employee ID", emp.employeeCode],
      ["Department", emp.department?.name || "—"],
      ["Designation", emp.designation?.name || "—"],
      ["Section", emp.section?.name || "—"],
      ["Store Location", emp.location?.name || "—"],
      ["Mobile Number", emp.mobile || "—"],
      ["Joining Date", fmtDate(emp.joiningDate)],
    ];

    let y = doc.y;
    for (const [label, value] of profileData) {
      doc.fontSize(9).font("Helvetica-Bold").fillColor("#334155").text(label, 40, y, { width: 150 });
      doc.fontSize(9).font("Helvetica").fillColor("#1e293b").text(value, 200, y, { width: 300 });
      y += 18;
    }
    doc.y = y + 10;

    // B. LOAN INFORMATION
    doc.fontSize(12).font("Helvetica-Bold").fillColor("#1e3a5f").text("B. LOAN INFORMATION");
    doc.moveDown(0.3);

    const loanData = [
      ["Loan Number", loan.reference],
      ["Loan Category", loan.category],
      ["Loan Purpose", loan.purpose],
      ["Application Date", fmtDate(loan.applicationDate)],
      ["Approval Date", fmtDate(loan.approvedAt)],
      ["Disbursement Date", fmtDate(loan.disbursementDate)],
      ["Original Principal", money(loan.principal)],
      ["Approved Principal", money(loan.principal)],
      ["Interest Rate", `${Number(loan.interestRate || 0).toFixed(2)}%`],
      ["Interest Method", loan.interestMethod || "ZERO_INTEREST"],
      ["Total Loan Tenure", `${loan.tenure} months`],
      ["Monthly EMI", money(loan.monthlyInstallment)],
      ["Total Interest", money(loan.totalInterest || 0)],
      ["Total Repayment Amount", money(loan.totalRepayment || 0)],
      ["First Repayment Date", fmtDate(loan.firstRepaymentDate)],
      ["Expected Final Repayment Date", fmtDate(loan.expectedCompletionDate)],
      ["Actual Completion Date", fmtDate(loan.actualCompletionDate)],
      ["Current Loan Status", loan.status],
    ];

    y = doc.y;
    for (const [label, value] of loanData) {
      doc.fontSize(9).font("Helvetica-Bold").fillColor("#334155").text(label, 40, y, { width: 180 });
      doc.fontSize(9).font("Helvetica").fillColor("#1e293b").text(value, 230, y, { width: 280 });
      y += 18;
    }
    doc.y = y + 10;

    // C. GUARANTOR / SURETY DETAILS
    if (loan.guarantorName) {
      doc.fontSize(12).font("Helvetica-Bold").fillColor("#1e3a5f").text("C. GUARANTOR / SURETY DETAILS");
      doc.moveDown(0.3);

      const guarantorData = [
        ["Guarantor Name", loan.guarantorName],
        ["Guarantor Employee ID", loan.guarantorEmployeeId?.toString() || "—"],
        ["Department", loan.guarantorDepartment || "—"],
        ["Designation", loan.guarantorDesignation || "—"],
        ["Mobile Number", loan.guarantorMobile || "—"],
        ["Relationship", loan.guarantorRelationship || "—"],
        ["Location", loan.guarantorLocation || "—"],
        ["Confirmed", loan.guarantorConfirmed ? "Yes" : "No"],
      ];

      y = doc.y;
      for (const [label, value] of guarantorData) {
        doc.fontSize(9).font("Helvetica-Bold").fillColor("#334155").text(label, 40, y, { width: 150 });
        doc.fontSize(9).font("Helvetica").fillColor("#1e293b").text(value, 200, y, { width: 300 });
        y += 18;
      }
      doc.y = y + 10;
    }

    // D. COMPLETE MONTHLY EMI SCHEDULE
    doc.fontSize(12).font("Helvetica-Bold").fillColor("#1e3a5f").text("D. COMPLETE MONTHLY EMI SCHEDULE");
    doc.moveDown(0.3);

    // Summary stats
    const paidCount = fullSchedule.filter(i => i.status === "PAID").length;
    const partialCount = fullSchedule.filter(i => i.status === "PARTIAL").length;
    const pendingCount = fullSchedule.filter(i => i.status === "PENDING").length;
    const overdueAmount = fullSchedule.filter(i => i.status === "PENDING" && i.dueDate < today).reduce((sum, i) => sum + i.emiDue, 0);

    doc.fontSize(9).fillColor("#334155").text(`Total Installments: ${fullSchedule.length} | Paid: ${paidCount} | Partial: ${partialCount} | Pending: ${pendingCount} | Overdue Amount: ${money(overdueAmount)}`);
    doc.moveDown(0.5);

    // Table header
    const colWidths = [30, 70, 70, 60, 60, 60, 60, 55, 60, 60];
    const headers = ["#", "Due Date", "Opening Bal", "Principal", "Interest", "EMI Due", "Amt Paid", "Payment Date", "Closing Bal", "Status"];
    let x = 40;

    doc.fontSize(7).font("Helvetica-Bold").fillColor("#ffffff");
    doc.rect(40, doc.y, colWidths.reduce((a, b) => a + b, 0), 18).fill("#1e3a5f");
    x = 40;
    for (let i = 0; i < headers.length; i++) {
      doc.fillColor("#ffffff").text(headers[i], x + 2, doc.y + 3, { width: colWidths[i] - 4, align: i === 0 ? "center" : "right" });
      x += colWidths[i];
    }
    doc.y += 18;

    // Table rows
    for (let i = 0; i < fullSchedule.length; i++) {
      const inst = fullSchedule[i];
      const rowColor = i % 2 === 0 ? "#f8fafc" : "#ffffff";
      doc.rect(40, doc.y, colWidths.reduce((a, b) => a + b, 0), 16).fill(rowColor);

      const rowData = [
        inst.number.toString(),
        fmtDate(inst.dueDate),
        money(inst.openingBalance),
        money(inst.principal),
        money(inst.interest),
        money(inst.emiDue),
        money(inst.amountPaid),
        inst.paymentDate ? fmtDate(inst.paymentDate) : "—",
        money(inst.closingBalance),
        inst.status,
      ];

      x = 40;
      for (let j = 0; j < rowData.length; j++) {
        doc.fontSize(7).font("Helvetica").fillColor(inst.status === "PAID" ? "#059669" : inst.status === "PARTIAL" ? "#d97706" : "#334155")
          .text(rowData[j], x + 2, doc.y + 2, { width: colWidths[j] - 4, align: j === 0 ? "center" : "right" });
        x += colWidths[j];
      }
      doc.y += 16;

      // Check if we need a new page
      if (doc.y > 750) {
        doc.addPage();
        // Redraw header
        doc.fontSize(7).font("Helvetica-Bold").fillColor("#ffffff");
        doc.rect(40, doc.y, colWidths.reduce((a, b) => a + b, 0), 18).fill("#1e3a5f");
        x = 40;
        for (let k = 0; k < headers.length; k++) {
          doc.fillColor("#ffffff").text(headers[k], x + 2, doc.y + 3, { width: colWidths[k] - 4, align: k === 0 ? "center" : "right" });
          x += colWidths[k];
        }
        doc.y += 18;
      }
    }

    doc.y += 10;

    // E. REPAYMENT HISTORY
    if (loan.repayments.length > 0) {
      doc.fontSize(12).font("Helvetica-Bold").fillColor("#1e3a5f").text("E. REPAYMENT HISTORY");
      doc.moveDown(0.3);

      for (const rep of loan.repayments) {
        doc.fontSize(9).font("Helvetica").fillColor("#1e293b")
          .text(`${fmtDate(rep.paymentDate)}  |  Ref: ${rep.reference}  |  Amount: ${money(rep.amount)}  ${rep.reversedAt ? " (REVERSED)" : ""}${rep.remarks ? `  |  ${rep.remarks}` : ""}`);
        doc.moveDown(0.2);
      }
      doc.moveDown(0.5);
    }

    // F. ATTACHED DOCUMENTS
    if (loan.documents.length > 0) {
      doc.fontSize(12).font("Helvetica-Bold").fillColor("#1e3a5f").text("F. ATTACHED DOCUMENTS");
      doc.moveDown(0.3);

      for (const docItem of loan.documents) {
        const ver = docItem.versions[0];
        doc.fontSize(9).font("Helvetica-Bold").fillColor("#1e293b").text(`${docItem.name} (${docItem.category})`);
        doc.fontSize(8).fillColor("#64748b").text(`Version: ${ver?.version || 1} | Type: ${ver?.mimeType || "—"} | Size: ${ver ? Math.round(ver.size / 1024) : "—"} KB | Status: ${docItem.status}`);
        doc.moveDown(0.3);
      }
      doc.moveDown(0.5);
    }

    // Footer
    doc.moveDown(1);
    doc.strokeColor("#cbd5e1").lineWidth(0.5).moveTo(40, doc.y).lineTo(555, doc.y).stroke();
    doc.moveDown(0.5);
    doc.fontSize(8).fillColor("#64748b").text(
      `Generated: ${new Date().toLocaleString("en-IN")} | Generated By: ${user.name} | Employee ID: ${emp.employeeCode} | Loan: ${loan.reference} | Page ${loanIndex + 1}`,
      { align: "center" }
    );
    doc.moveDown(0.5);
    doc.fontSize(8).fillColor("#64748b").text("Authorized Signature: _________________________", { align: "right" });
  }

  doc.end();

  return new Response(stream as any, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="BSC-Loan-Statement-${loans[0].employee.employeeCode}-${loans[0].reference}.pdf"`,
    },
  });
});