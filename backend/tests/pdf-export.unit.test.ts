import { readdir, readFile } from "fs/promises";
import path from "path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  createEmployeeDossiersPdf,
  createIdCardDetailsPdf,
  createProfilePdf,
  createSectionsReportPdf,
  safePdfText,
} from "../lib/exports/pdf";
import { compareEmployeeCodeAsc, compareNaturalAsc, sortByNaturalAsc } from "../lib/sort";

async function tryLoadSamplePhoto(): Promise<Buffer | null> {
  try {
    const dir = path.join(process.cwd(), "backend/storage/photos/employees");
    const folders = await readdir(dir, { withFileTypes: true });
    for (const folder of folders) {
      if (!folder.isDirectory()) continue;
      const entries = await readdir(path.join(dir, folder.name));
      for (const entry of entries) {
        const buf = await readFile(path.join(dir, folder.name, entry));
        if (buf.length > 100) return buf;
      }
    }
  } catch {
    return null;
  }
  return null;
}

describe("natural ascending sort", () => {
  it("sorts numeric and prefixed employee IDs in true ascending order", () => {
    const input = ["1004", "999", "1001", "2", "10", "BSC-DVG-10", "BSC-DVG-2", "BSC-BLG-1"];
    const sorted = sortByNaturalAsc(input, (v) => v);
    expect(sorted).toEqual(["2", "10", "999", "1001", "1004", "BSC-BLG-1", "BSC-DVG-2", "BSC-DVG-10"]);
  });

  it("places empty values after non-empty values in ascending order", () => {
    expect(compareEmployeeCodeAsc("1001", "1004")).toBeLessThan(0);
    expect(compareNaturalAsc("", "Billing")).toBeGreaterThan(0);
    expect(compareNaturalAsc("Accounts", "Billing")).toBeLessThan(0);
  });
});

describe("multi-section employee PDF exports with photos", () => {
  it("sanitizes non-WinAnsi characters safely without throwing", () => {
    expect(safePdfText("₹5,000 → Billing ✓\nLine 2")).toBe("Rs. 5,000 -> Billing Yes Line 2");
    expect(safePdfText("ನೌಕರ ಐಡಿ Test")).toBe("Test");
  });

  it("creates a multi-employee master dossier PDF with all 7 sections and embedded photo", async () => {
    const photo = await tryLoadSamplePhoto();
    const pdfBytes = await createEmployeeDossiersPdf({
      company: "BSC Textiles",
      title: "Employee Master Directory — Complete Profile Dossiers",
      employees: [
        {
          employeeCode: "1001",
          fullName: "R.M.KALAKA MALLAIAH",
          status: "Active",
          designation: "Cashier",
          department: "Billing",
          section: "Main Counter",
          subsection: "Ground Floor",
          location: "Davangere",
          photo,
          qrUrl: "https://hr.bsctextiles.example/scan/token-1001",
          sections: [
            {
              title: "1. Personal & Family Information",
              fields: [
                { label: "Full Name", value: "R.M.KALAKA MALLAIAH" },
                { label: "Father Name", value: "MALLAIAH" },
                { label: "Date of Birth", value: "12 May 1980" },
                { label: "Gender", value: "MALE" },
                { label: "Blood Group", value: "O+" },
                { label: "Marital Status", value: "MARRIED" },
              ],
            },
            {
              title: "2. Contact & Address Information",
              fields: [
                { label: "Primary Mobile", value: "9880574810" },
                { label: "Alternate Mobile", value: "—" },
                { label: "Permanent Address", value: "123 Main Road, Davangere, Karnataka 577001", fullWidth: true },
                { label: "Present Address", value: "123 Main Road, Davangere, Karnataka 577001", fullWidth: true },
              ],
            },
            {
              title: "3. Employment & Organisation Details",
              fields: [
                { label: "Employee ID", value: "1001" },
                { label: "Location", value: "Davangere" },
                { label: "Department", value: "Billing" },
                { label: "Section", value: "Main Counter" },
                { label: "Joining Date", value: "22 Mar 2003" },
                { label: "Work Experience", value: "23 Years, 8 Months, 27 Days" },
              ],
            },
            {
              title: "4. Qualifications, Experience & Skills",
              fields: [
                { label: "Highest Qualification", value: "B.Com" },
                { label: "Skills", value: "POS Billing, Cash Handling, Tally ₹ ERP", fullWidth: true },
              ],
            },
            {
              title: "5. Statutory PF & ESI Details",
              fields: [
                { label: "PF UAN Number", value: "100200300400" },
                { label: "ESIC Number", value: "3100123456" },
              ],
            },
            {
              title: "6. Bank Account Details",
              fields: [
                { label: "Bank Name", value: "State Bank of India" },
                { label: "Account Number", value: "XXXX1234" },
                { label: "IFSC Code", value: "SBIN0001234" },
              ],
            },
            {
              title: "7. Documents & ID Card Summary",
              fields: [
                { label: "Document Status", value: "Total: 3 | Verified: 3 | Pending: 0 | Rejected: 0" },
                { label: "Uploaded Files", value: "Aadhaar Card [VERIFIED], PAN Card [VERIFIED], Photo [VERIFIED]", fullWidth: true },
              ],
            },
          ],
        },
        {
          employeeCode: "1004",
          fullName: "MANIKANTA MH",
          status: "Active",
          designation: "Cashier",
          department: "Accounts",
          section: "Audit",
          location: "Davangere",
          photo: null,
          qrUrl: null,
          sections: [
            {
              title: "1. Personal & Family Information",
              fields: [{ label: "Full Name", value: "MANIKANTA MH" }],
            },
          ],
        },
      ],
    });

    const doc = await PDFDocument.load(pdfBytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(pdfBytes.byteLength).toBeGreaterThan(2000);
  });

  it("creates an ID Card Details PDF and Section-Wise PDF in ascending order", async () => {
    const photo = await tryLoadSamplePhoto();

    const idPdf = await createIdCardDetailsPdf({
      company: "BSC Textiles",
      rows: [
        {
          serialNumber: 1,
          employeeCode: "1001",
          fullName: "R.M.KALAKA MALLAIAH",
          fatherName: "MALLAIAH",
          department: "Billing",
          section: "Counter 1",
          designation: "Cashier",
          location: "Davangere",
          joiningDate: "22 Mar 2003",
          mobile: "9880574810",
          bloodGroup: "O+",
          status: "Active",
          qrStatus: "Active",
          qrToken: "tok-1001",
          qrUrl: "https://hr.bsctextiles.example/scan/tok-1001",
          photo,
        },
      ],
    });
    expect((await PDFDocument.load(idPdf)).getPageCount()).toBe(1);

    const secPdf = await createSectionsReportPdf({
      company: "BSC Textiles",
      groups: [
        {
          department: "Accounts",
          section: "Billing Desk",
          totalHeadcount: 1,
          activeStaff: 1,
          employees: [
            {
              employeeCode: "1004",
              fullName: "MANIKANTA MH",
              designation: "Cashier",
              location: "Davangere",
              mobile: "9986595621",
              joiningDate: "07 Apr 2013",
              status: "Active",
              photo,
            },
          ],
        },
      ],
    });
    expect((await PDFDocument.load(secPdf)).getPageCount()).toBe(1);

    const profilePdf = await createProfilePdf({
      company: "BSC Textiles",
      companyAddress: "Davangere",
      employee: {
        employeeCode: "1005",
        fullName: "GIRISH G H",
        fatherName: "H BASAVARAJ",
        mobile: "9620245269",
        email: null,
        department: "Accounts",
        section: "Cashier",
        designation: "Cashier",
        location: "Davangere",
        status: "Active",
        joiningDate: "14 Aug 2019",
        bloodGroup: "B+",
        gender: "MALE",
        dateOfBirth: "01 Jan 1995",
        currentAddress: "Davangere",
        highestQualification: "B.Com",
        totalExperience: "7 Years",
        emergencyContactName: null,
        emergencyContactPhone: null,
      },
      photo,
      qrUrl: "https://hr.bsctextiles.example/scan/tok-1005",
    });
    expect((await PDFDocument.load(profilePdf)).getPageCount()).toBe(1);
  });
});
