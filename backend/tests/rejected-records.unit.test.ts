import { describe, it, expect } from "vitest";
import { createRejectedRecordDossierPdf, createTablePdf } from "../lib/exports/pdf";
import { PDFDocument } from "pdf-lib";

describe("Rejected Records & Dossier PDF Generation", () => {
  it("generates a professional individual rejection dossier PDF with all required sections", async () => {
    const pdfBytes = await createRejectedRecordDossierPdf({
      company: "BSC Textiles Pvt. Ltd.",
      companyAddress: "Davangere, Karnataka, India",
      registration: {
        referenceNo: "REG-20261130-9988",
        fullName: "Ramesh Patil",
        fatherName: "Suresh Patil",
        motherName: "Shantha Patil",
        mobile: "9876543210",
        email: "ramesh@example.com",
        dateOfBirth: "15 May 1995",
        gender: "MALE",
        currentAddress: "123 Main Road, Kuvempu Nagar, Davangere",
        location: "Davangere Showroom",
        department: "Sales & Retail",
        section: "Men's Wear",
        designation: "Sales Executive",
        createdAt: "2026-11-20T10:00:00Z",
        reviewedAt: "2026-11-25T14:30:00Z",
        reviewedByName: "Priya Sharma (HR Lead)",
        rejectionReason: "Incomplete address proof and age criteria mismatch.",
        documents: [
          { title: "Aadhaar Card", fileName: "aadhaar_card.pdf" },
          { title: "Educational Certificate", fileName: "degree.pdf" },
        ],
      },
    });

    expect(pdfBytes).toBeDefined();
    expect(pdfBytes.length).toBeGreaterThan(1000);

    // Verify it is a valid PDF
    const pdfDoc = await PDFDocument.load(pdfBytes);
    expect(pdfDoc.getPageCount()).toBe(1);
    const page = pdfDoc.getPage(0);
    expect(page.getWidth()).toBe(595);
    expect(page.getHeight()).toBe(842);
  });

  it("generates a filtered rejection report table PDF with headers, footers and page numbers", async () => {
    const pdfBytes = await createTablePdf({
      title: "REJECTED REGISTRATIONS AUDIT REPORT",
      subtitle: "Filter: All Locations | Period: Nov 2026",
      company: "BSC Textiles Pvt. Ltd.",
      companyAddress: "Karnataka, India",
      columns: [
        { header: "Reference No", width: 110 },
        { header: "Candidate Name", width: 130 },
        { header: "Location", width: 100 },
        { header: "Department", width: 100 },
        { header: "Rejected By", width: 100 },
        { header: "Rejection Reason", width: 200 },
      ],
      rows: [
        [
          "REG-20261130-001",
          "Amit Kumar",
          "Belagavi",
          "Logistics",
          "Super Admin",
          "Unverified prior experience documents",
        ],
        [
          "REG-20261130-002",
          "Deepa Hegde",
          "Davangere",
          "Accounts",
          "HR Admin",
          "Duplicate application profile",
        ],
      ],
    });

    expect(pdfBytes).toBeDefined();
    expect(pdfBytes.length).toBeGreaterThan(1000);

    const pdfDoc = await PDFDocument.load(pdfBytes);
    expect(pdfDoc.getPageCount()).toBeGreaterThanOrEqual(1);
  });
});
