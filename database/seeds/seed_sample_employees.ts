import type { MysqlClient as PrismaClient } from "../../backend/database/mysql-client";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const prisma = new PrismaClient();

const SAMPLE_EMPLOYEES = [
  {
    employeeCode: "BSC0001",
    fullName: "Anand Kumar Patil",
    fatherName: "Kumar Patil",
    motherName: "Laxmi Patil",
    dob: "1992-05-14",
    gender: "MALE" as const,
    bloodGroup: "B+",
    maritalStatus: "MARRIED" as const,
    mobile: "9845123456",
    altMobile: "9448123456",
    email: "anand.patil@bsctextiles.com",
    permAddress: "#42, 3rd Cross, Vidyanagar, Hubballi, Karnataka 580021",
    presAddress: "#42, 3rd Cross, Vidyanagar, Hubballi, Karnataka 580021",
    district: "Dharwad",
    state: "Karnataka",
    pincode: "580021",
    joiningDate: "2021-03-15",
    qualification: "B.Com (Finance)",
    experience: "6 Years",
    prevCompany: "Bombay Dyeing Hubballi",
    skills: "Showroom Billing, Inventory Audit, Team Leadership, Customer Relations",
    emergencyName: "Kumar Patil",
    emergencyPhone: "9448123456",
    emergencyRelation: "Father",
    uan: "101456789012",
    pfMember: "KN/HUB/0045678/000/0001245",
    esic: "31004567890001001",
    bankName: "State Bank of India",
    accHolder: "Anand Kumar Patil",
    accNumber: "30458912345",
    ifsc: "SBIN0000844",
    branch: "Hubballi Main Branch",
    locCode: "HUB",
    deptName: "Menswear",
    secName: "Formal Shirts",
    desigName: "Senior Sales Executive",
  },
  {
    employeeCode: "BSC0002",
    fullName: "Pooja Hegde",
    fatherName: "Mahabaleshwar Hegde",
    motherName: "Girija Hegde",
    dob: "1995-08-22",
    gender: "FEMALE" as const,
    bloodGroup: "O+",
    maritalStatus: "SINGLE" as const,
    mobile: "9900123456",
    altMobile: "9900987654",
    email: "pooja.hegde@bsctextiles.com",
    permAddress: "H.No 12, Tilakwadi, Belagavi, Karnataka 590006",
    presAddress: "H.No 12, Tilakwadi, Belagavi, Karnataka 590006",
    district: "Belagavi",
    state: "Karnataka",
    pincode: "590006",
    joiningDate: "2022-06-01",
    qualification: "Diploma in Fashion & Apparel Design",
    experience: "4 Years",
    prevCompany: "FabIndia Belagavi",
    skills: "Silk Saree Draping, Customer Styling, Bridal Saree Consultation",
    emergencyName: "Mahabaleshwar Hegde",
    emergencyPhone: "9900987654",
    emergencyRelation: "Father",
    uan: "101456789013",
    pfMember: "KN/BEL/0045678/000/0001246",
    esic: "31004567890001002",
    bankName: "Canara Bank",
    accHolder: "Pooja Hegde",
    accNumber: "0456101045891",
    ifsc: "CNRB0000543",
    branch: "Tilakwadi Belagavi",
    locCode: "BEL",
    deptName: "Silk Sarees",
    secName: "Kanchipuram Silk",
    desigName: "Senior Sales Executive",
  },
  {
    employeeCode: "BSC0003",
    fullName: "Raghavendra Rao",
    fatherName: "Srinivas Rao",
    motherName: "Shobha Rao",
    dob: "1990-11-05",
    gender: "MALE" as const,
    bloodGroup: "A+",
    maritalStatus: "MARRIED" as const,
    mobile: "9880123456",
    altMobile: "9880987654",
    email: "raghavendra.rao@bsctextiles.com",
    permAddress: "Door No 88, PB Road, Davangere, Karnataka 577002",
    presAddress: "Door No 88, PB Road, Davangere, Karnataka 577002",
    district: "Davangere",
    state: "Karnataka",
    pincode: "577002",
    joiningDate: "2020-01-10",
    qualification: "Bachelor of Business Administration (BBA)",
    experience: "8 Years",
    prevCompany: "Raymond Retail Showroom",
    skills: "Showroom Floor Operations, Cash Management, POS ERP",
    emergencyName: "Srinivas Rao",
    emergencyPhone: "9880987654",
    emergencyRelation: "Father",
    uan: "101456789014",
    pfMember: "KN/DAV/0045678/000/0001247",
    esic: "31004567890001003",
    bankName: "HDFC Bank",
    accHolder: "Raghavendra Rao",
    accNumber: "50100234567891",
    ifsc: "HDFC0000245",
    branch: "PB Road Davangere",
    locCode: "DAV",
    deptName: "Suitings & Shirtings",
    secName: "Raymond Suiting",
    desigName: "Floor Supervisor",
  },
  {
    employeeCode: "BSC0004",
    fullName: "Sunita Sharma",
    fatherName: "Ramesh Sharma",
    motherName: "Kamala Sharma",
    dob: "1996-03-28",
    gender: "FEMALE" as const,
    bloodGroup: "AB+",
    maritalStatus: "MARRIED" as const,
    mobile: "9741123456",
    altMobile: "9741987654",
    email: "sunita.sharma@bsctextiles.com",
    permAddress: "Flat 204, Gopi Circle, Shivamogga, Karnataka 577201",
    presAddress: "Flat 204, Gopi Circle, Shivamogga, Karnataka 577201",
    district: "Shivamogga",
    state: "Karnataka",
    pincode: "577201",
    joiningDate: "2023-04-12",
    qualification: "B.Sc (Textile Science)",
    experience: "3 Years",
    prevCompany: "Manyavar Mohey Showroom",
    skills: "Kidswear Merchandising, Stock Replenishment, Customer Care",
    emergencyName: "Ramesh Sharma",
    emergencyPhone: "9741987654",
    emergencyRelation: "Father",
    uan: "101456789015",
    pfMember: "KN/SHI/0045678/000/0001248",
    esic: "31004567890001004",
    bankName: "Kotak Mahindra Bank",
    accHolder: "Sunita Sharma",
    accNumber: "9012345678",
    ifsc: "KKBK0008123",
    branch: "Gopi Circle Shivamogga",
    locCode: "SHI",
    deptName: "Kids Wear",
    secName: "Girls Ethnic",
    desigName: "Sales Assistant",
  },
  {
    employeeCode: "BSC0005",
    fullName: "Manjunath Basavaraj Gowda",
    fatherName: "Basavaraj Gowda",
    motherName: "Parvathi Gowda",
    dob: "1988-12-10",
    gender: "MALE" as const,
    bloodGroup: "O-",
    maritalStatus: "MARRIED" as const,
    mobile: "9611123456",
    altMobile: "9611987654",
    email: "manjunath.gowda@bsctextiles.com",
    permAddress: "Near KIMS, Keshwapur, Hubballi, Karnataka 580023",
    presAddress: "Near KIMS, Keshwapur, Hubballi, Karnataka 580023",
    district: "Dharwad",
    state: "Karnataka",
    pincode: "580023",
    joiningDate: "2018-08-01",
    qualification: "MBA (Operations)",
    experience: "10 Years",
    prevCompany: "Reliance Retail Ltd",
    skills: "Store Operations, Logistics, ERP, Supply Chain, Staff Management",
    emergencyName: "Parvathi Gowda",
    emergencyPhone: "9611987654",
    emergencyRelation: "Mother",
    uan: "101456789016",
    pfMember: "KN/HUB/0045678/000/0001249",
    esic: "31004567890001005",
    bankName: "State Bank of India",
    accHolder: "Manjunath Basavaraj Gowda",
    accNumber: "20124578963",
    ifsc: "SBIN0000844",
    branch: "Keshwapur Hubballi",
    locCode: "HUB",
    deptName: "Warehouse & Logistics",
    secName: "Central Dispatch",
    desigName: "Store Manager",
  },
];

// 1x1 transparent PNG buffer for employee photos
const SAMPLE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

async function main() {
  console.log("Seeding comprehensive employee master records...");

  const activeStatus = await prisma.employeeStatus.findFirst({ where: { code: "ACTIVE" } }) ??
    await prisma.employeeStatus.create({ data: { code: "ACTIVE", name: "Active", sortOrder: 1 } });

  const fullTime = await prisma.employmentType.findFirst({ where: { name: { contains: "Full" } } }) ??
    await prisma.employmentType.create({ data: { name: "Full Time Regular" } });

  const manager = await prisma.reportingManager.findFirst();
  const superAdmin = await prisma.user.findFirst({ where: { email: "admin@bsctextiles.com" } });

  const storageDir = path.resolve(process.cwd(), "backend/storage/photos/employees");
  fs.mkdirSync(storageDir, { recursive: true });

  for (const emp of SAMPLE_EMPLOYEES) {
    const location = await prisma.location.findUnique({ where: { code: emp.locCode } }) ??
      await prisma.location.findFirst();

    let department = await prisma.department.findFirst({ where: { name: emp.deptName } });
    if (!department) {
      department = await prisma.department.create({
        data: { name: emp.deptName, storeId: location?.id },
      });
    }

    let section = await prisma.employeeSection.findFirst({ where: { name: emp.secName } });
    if (!section) {
      section = await prisma.employeeSection.create({
        data: { name: emp.secName, departmentId: department.id },
      });
    }

    let designation = await prisma.designation.findFirst({ where: { name: emp.desigName } });
    if (!designation) {
      designation = await prisma.designation.create({ data: { name: emp.desigName } });
    }

    // Write photo file
    const photoFileName = `${emp.employeeCode.toLowerCase()}-photo.png`;
    const photoRelPath = `photos/employees/${photoFileName}`;
    const photoAbsPath = path.resolve(storageDir, photoFileName);
    fs.writeFileSync(photoAbsPath, SAMPLE_PNG);

    const maskedAcc = emp.accNumber.length > 4
      ? "X".repeat(emp.accNumber.length - 4) + emp.accNumber.slice(-4)
      : emp.accNumber;

    const employee = await prisma.employee.upsert({
      where: { employeeCode: emp.employeeCode },
      update: {
        fullName: emp.fullName,
        fatherName: emp.fatherName,
        motherName: emp.motherName,
        dateOfBirth: new Date(emp.dob),
        gender: emp.gender,
        bloodGroup: emp.bloodGroup,
        maritalStatus: emp.maritalStatus,
        mobile: emp.mobile,
        altMobile: emp.altMobile,
        email: emp.email,
        permanentAddress: emp.permAddress,
        currentAddress: emp.presAddress,
        district: emp.district,
        state: emp.state,
        pincode: emp.pincode,
        joiningDate: new Date(emp.joiningDate),
        highestQualification: emp.qualification,
        totalExperience: emp.experience,
        previousCompany: emp.prevCompany,
        skills: emp.skills,
        emergencyContactName: emp.emergencyName,
        emergencyContactPhone: emp.emergencyPhone,
        emergencyContactRelation: emp.emergencyRelation,
        uanNumber: emp.uan,
        pfMemberId: emp.pfMember,
        esicNumber: emp.esic,
        bankName: emp.bankName,
        accountHolderName: emp.accHolder,
        ifscCode: emp.ifsc,
        branch: emp.branch,
        photoPath: photoRelPath,
        statusCode: activeStatus.code,
        departmentId: department.id,
        sectionId: section.id,
        designationId: designation.id,
        locationId: location?.id,
        employmentTypeId: fullTime.id,
        reportingManagerId: manager?.id,
      },
      create: {
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        fatherName: emp.fatherName,
        motherName: emp.motherName,
        dateOfBirth: new Date(emp.dob),
        gender: emp.gender,
        bloodGroup: emp.bloodGroup,
        maritalStatus: emp.maritalStatus,
        mobile: emp.mobile,
        altMobile: emp.altMobile,
        email: emp.email,
        permanentAddress: emp.permAddress,
        currentAddress: emp.presAddress,
        district: emp.district,
        state: emp.state,
        pincode: emp.pincode,
        joiningDate: new Date(emp.joiningDate),
        highestQualification: emp.qualification,
        totalExperience: emp.experience,
        previousCompany: emp.prevCompany,
        skills: emp.skills,
        emergencyContactName: emp.emergencyName,
        emergencyContactPhone: emp.emergencyPhone,
        emergencyContactRelation: emp.emergencyRelation,
        uanNumber: emp.uan,
        pfMemberId: emp.pfMember,
        esicNumber: emp.esic,
        bankName: emp.bankName,
        accountHolderName: emp.accHolder,
        ifscCode: emp.ifsc,
        branch: emp.branch,
        photoPath: photoRelPath,
        statusCode: activeStatus.code,
        departmentId: department.id,
        sectionId: section.id,
        designationId: designation.id,
        locationId: location?.id,
        employmentTypeId: fullTime.id,
        reportingManagerId: manager?.id,
      },
    });

    // Create / Update Photo Record
    await prisma.employeePhoto.create({
      data: {
        employeeId: employee.id,
        filePath: photoRelPath,
        mimeType: "image/png",
        size: SAMPLE_PNG.length,
        isPrimary: true,
        uploadedById: superAdmin?.id,
      },
    }).catch(() => undefined);

    // Active QR Token
    const existingQr = await prisma.employeeQrToken.findFirst({
      where: { employeeId: employee.id, isActive: true },
    });
    if (!existingQr) {
      const token = `BSC-QR-${emp.employeeCode}-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
      await prisma.employeeQrToken.create({
        data: {
          employeeId: employee.id,
          token,
          isActive: true,
          createdById: superAdmin?.id,
        },
      });
    }

    // PF Details
    await prisma.employeePfDetail.upsert({
      where: { employeeId: employee.id },
      update: {
        uanNumber: emp.uan,
        pfMemberId: emp.pfMember,
        verificationStatus: "VERIFIED",
        verifiedById: superAdmin?.id,
        verifiedAt: new Date(),
      },
      create: {
        employeeId: employee.id,
        uanNumber: emp.uan,
        pfMemberId: emp.pfMember,
        registrationDate: new Date(emp.joiningDate),
        employeeContributionRate: 12.0,
        employerContributionRate: 12.0,
        nominationStatus: "APPROVED",
        nomineeName: emp.emergencyName,
        nomineeRelation: emp.emergencyRelation,
        nomineePercentage: 100,
        verificationStatus: "VERIFIED",
        verifiedById: superAdmin?.id,
        verifiedAt: new Date(),
      },
    });

    // ESI Details
    await prisma.employeeEsiDetail.upsert({
      where: { employeeId: employee.id },
      update: {
        esicNumber: emp.esic,
        verificationStatus: "VERIFIED",
        verifiedById: superAdmin?.id,
        verifiedAt: new Date(),
      },
      create: {
        employeeId: employee.id,
        esicNumber: emp.esic,
        registrationDate: new Date(emp.joiningDate),
        isEligible: true,
        employeeContributionRate: 0.75,
        employerContributionRate: 3.25,
        dispensary: `${location?.name ?? "District"} ESI Dispensary`,
        verificationStatus: "VERIFIED",
        verifiedById: superAdmin?.id,
        verifiedAt: new Date(),
      },
    });

    // Bank Details
    await prisma.employeeBankDetail.upsert({
      where: { employeeId: employee.id },
      update: {
        bankName: emp.bankName,
        accountHolderName: emp.accHolder,
        accountNumberMasked: maskedAcc,
        ifscCode: emp.ifsc,
        branchName: emp.branch,
        verificationStatus: "VERIFIED",
        verifiedById: superAdmin?.id,
        verifiedAt: new Date(),
      },
      create: {
        employeeId: employee.id,
        bankName: emp.bankName,
        accountHolderName: emp.accHolder,
        accountNumberEncrypted: emp.accNumber,
        accountNumberMasked: maskedAcc,
        ifscCode: emp.ifsc,
        branchName: emp.branch,
        accountType: "SAVINGS",
        verificationStatus: "VERIFIED",
        verifiedById: superAdmin?.id,
        verifiedAt: new Date(),
      },
    });

    // Sample Document
    const category = await prisma.documentCategory.findFirst({ where: { name: "Identity Documents" } }) ??
      await prisma.documentCategory.findFirst();
    if (category) {
      await prisma.employeeDocument.create({
        data: {
          employeeId: employee.id,
          categoryId: category.id,
          title: "Aadhaar Card Copy",
          fileName: `${emp.employeeCode}_Aadhaar.pdf`,
          filePath: `documents/employee-${employee.id}/aadhaar.pdf`,
          mimeType: "application/pdf",
          size: 1024,
          version: 1,
          isCurrent: true,
          verificationStatus: "VERIFIED",
          uploadedById: superAdmin?.id,
          verifiedById: superAdmin?.id,
          verifiedAt: new Date(),
        },
      }).catch(() => undefined);
    }
  }

  const count = await prisma.employee.count();
  console.log(`Successfully seeded sample employees! Total employees now in database: ${count}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
