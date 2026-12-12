import { employeeInScope } from "@bsc/backend/lib/data-scope";
import { redactEmployee, sectionAccess } from "@bsc/backend/lib/sections";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  Clock,
  CreditCard,
  Download,
  FileText,
  IdCard,
  Mail,
  MapPin,
  Phone,
  Printer,
  ShieldCheck,
} from "lucide-react";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { recordFromPage } from "@bsc/backend/lib/audit-trail/page";
import { db, ensureDbSynced } from "@bsc/backend/lib/db";
import { decryptSecret, maskAccount, maskAadhaar, maskPan } from "@bsc/backend/lib/crypto";
import { formatDate, formatDateTime, initials, titleCase } from "@bsc/backend/lib/format";
import { calculateExactExperience } from "@bsc/backend/lib/experience";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { UniversalImageManager } from "@/components/images/universal-image-manager";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmployeeActions } from "@/components/employees/employee-actions";
import { EmployeePhotoAvatar } from "@/components/employees/photo-avatar";
import { PhotoUploadDialog } from "@/components/employees/photo-upload-dialog";
import { DocumentsPanel } from "@/components/employees/documents-panel";
import { QrPanel } from "@/components/employees/qr-panel";
import { SensitiveReveal } from "@/components/employees/sensitive-reveal";
import { BirthdayWishes } from "@/components/employees/birthday-wishes";
import { LoanDetails } from "@/components/employees/loan-details";
import { LifecycleDetail } from "@/components/audit/lifecycle-detail";
import { getRegistrationOptions } from "@bsc/backend/lib/masters";
import { composeAddress, readAddress } from "@bsc/backend/lib/address";
import type { EmployeeDocumentDbRow, AssignmentHistoryRow, ActivityLogRow } from "@/types/db-rows";

export const dynamic = "force-dynamic";

const employeeInclude = {
  department: true,
  section: true,
  subsection: true,
  floor: true,
  designation: true,
  location: true,
  employmentType: true,
  reportingManager: true,
  status: true,
  pfDetail: { include: { verifiedBy: { select: { name: true } } } },
  esiDetail: { include: { verifiedBy: { select: { name: true } } } },
  bankDetail: { include: { verifiedBy: { select: { name: true } } } },
  documents: {
    orderBy: [{ uploadedAt: "desc" as const }],
    include: {
      category: { select: { id: true, name: true } },
      uploadedBy: { select: { name: true } },
      verifiedBy: { select: { name: true } },
    },
  },
  qrTokens: { where: { isActive: true }, orderBy: { createdAt: "desc" as const }, take: 1 },
  registration: { select: { referenceNo: true } },
  activityLogs: { orderBy: { createdAt: "desc" as const }, take: 50, include: { actor: { select: { name: true } } } },
  assignmentHistory: {
    orderBy: { effectiveAt: "desc" as const },
    take: 20,
    include: { changedBy: { select: { name: true } } },
  },
} satisfies Parameters<typeof db.employee.findUnique>[0]["include"];

export default async function EmployeeProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser("employees.view");
  const { id } = await params;
  const search = await searchParams;
  const employeeId = Number(id);
  if (!Number.isFinite(employeeId)) notFound();

  let employee = null;
  try {
    employee = await db.employee.findUnique({
      where: { id: employeeId },
      include: employeeInclude,
    });
  } catch (error) {
    console.error("Database query fallback for employee profile:", error);
    await ensureDbSynced().catch(() => undefined);
    employee = await db.employee.findUnique({
      where: { id: employeeId },
      include: employeeInclude,
    }).catch(() => null);
  }

  if (!employee) notFound();
  // Record-level access: other employees' records look like they do not exist.
  if (!employeeInScope(user, employee)) notFound();
  // Profile view audit: once per viewer per employee per 10 minutes (live refreshes re-render this page).
  await recordFromPage(
    user,
    {
      eventType: "EMPLOYEE_VIEWED",
      description: `${user.name} viewed the profile of ${employee.employeeCode}`,
      permission: "employees.view",
      employeeId: employee.id,
      employeeCode: employee.employeeCode,
      employeeName: employee.fullName,
      locationId: employee.locationId,
      entity: "employee",
      entityId: employee.id,
      idempotencyKey: `emp-view:${employee.id}:${user.id}:${Math.floor(Date.now() / 600_000)}`,
    },
    `/dashboard/employees/${employee.id}`,
  );
  // Section-level access: hidden sections are removed before anything renders
  // or is passed to client components.
  const sections = sectionAccess(user);
  employee = redactEmployee(employee, sections);
  const showTab: Record<string, boolean> = {
    personal: sections.view.has("personal") || sections.view.has("family"),
    contact: sections.view.has("contact") || sections.view.has("address"),
    employment: sections.view.has("employment"),
    organization: sections.view.has("department"),
    documents: sections.view.has("documents"),
    pfEsi: sections.view.has("salary"),
    bank: sections.view.has("salary"),
    idCard: sections.view.has("qr"),
    activity: sections.view.has("history"),
    additional: sections.view.has("additional"),
    loans: sections.view.has("loans") && can(user, "loans.view"),
    birthday: true,
  };

  const [options, statuses, categories] = await Promise.all([
    getRegistrationOptions(),
    db.employeeStatus.findMany({ orderBy: { sortOrder: "asc" } }),
    db.documentCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
  ]);

  const currentDocs = employee.documents.filter((d: EmployeeDocumentDbRow) => d.isCurrent);
  const requestedTab = typeof search.tab === "string" ? search.tab : "personal";
  const defaultTab = showTab[requestedTab] ? requestedTab : Object.keys(showTab).find((t) => showTab[t]) ?? "birthday";
  const canEdit = can(user, "employees.edit") && sections.edit.size > 0;
  const canEditSensitive = canEdit && !user.restricted && sections.view.has("salary");
  const activeQr = employee.qrTokens[0];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/dashboard/employees" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-brand-700">
          <ArrowLeft className="h-4 w-4" /> Back to directory
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {can(user, "exports.view") ? (
            <>
              <a
                href={`/api/exports?report=profile&format=pdf&employeeId=${employee.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" /> Profile PDF
              </a>
              <a
                href={`/api/exports?report=id-card&format=pdf&employeeId=${employee.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-lg border border-brand-300 bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-800 hover:bg-brand-100"
              >
                <IdCard className="h-4 w-4" /> ID Card PDF
              </a>
            </>
          ) : null}
        </div>
      </div>

      {search.scanned ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-emerald-600" />
          QR code verified successfully — you are viewing the authorised employee profile.
        </div>
      ) : null}

      {/* Profile Header Card */}
      <div className="card overflow-hidden">
        <div className="h-24 bg-gradient-to-r from-brand-900 via-brand-800 to-brand-700" />
        <div className="px-5 pb-5">
          <div className="-mt-12 flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-end gap-4">
              <div className="group relative">
                <EmployeePhotoAvatar
                  employeeId={employee.id}
                  fullName={employee.fullName}
                  hasPhoto={Boolean(employee.photoPath)}
                />
                {canEdit && sections.edit.has("photo") ? (
                  <div className="absolute -bottom-2 -right-2">
                    <PhotoUploadDialog
                      employeeId={employee.id}
                      employeeName={employee.fullName}
                      currentPhotoPath={employee.photoPath}
                      canEdit={canEdit}
                    />
                  </div>
                ) : null}
              </div>

              <div className="pb-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl font-bold text-slate-900">{employee.fullName}</h1>
                  <StatusBadge status={employee.statusCode} label={employee.status.name} />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-mono font-bold text-brand-700 bg-brand-50 px-2 py-0.5 rounded border border-brand-200">
                    {employee.employeeCode}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="font-medium text-slate-700">{employee.designation?.name ?? "No Designation"}</span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-600">{employee.department?.name ?? "No Department"}</span>
                  {employee.section?.name ? (
                    <>
                      <span className="text-slate-400">/</span>
                      <span className="text-slate-600">{employee.section.name}</span>
                    </>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pb-1">
              {can(user, "lifecycle.view") || can(user, "audit_trail.view") ? (
                <Link
                  href={`/dashboard/lifecycle/e-${employee.id}`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Lifecycle &amp; activity
                </Link>
              ) : null}
              <EmployeeActions
                employee={{
                  id: employee.id,
                  employeeCode: employee.employeeCode,
                  fullName: employee.fullName,
                  guardianRelation: employee.guardianRelation ?? "FATHER",
                  fatherName: employee.fatherName,
                  dateOfBirth: employee.dateOfBirth?.toISOString() ?? null,
                  gender: employee.gender,
                  mobile: employee.mobile,
                  altMobile: employee.altMobile,
                  email: employee.email,
                  bloodGroup: employee.bloodGroup,
                  maritalStatus: employee.maritalStatus,
                  currentAddress: employee.currentAddress,
                  permanentAddress: employee.permanentAddress,
                  state: employee.state,
                  district: employee.district,
                  pincode: employee.pincode,
                  departmentId: employee.departmentId,
                  sectionId: employee.sectionId,
                  subsectionId: employee.subsectionId,
                  floorId: employee.floorId,
                  designationId: employee.designationId,
                  locationId: employee.locationId,
                  employmentTypeId: employee.employmentTypeId,
                  reportingManagerId: employee.reportingManagerId,
                  joiningDate: employee.joiningDate?.toISOString() ?? null,
                  assignedFloor: employee.assignedFloor,
                  highestQualification: employee.highestQualification,
                  educationDetails: employee.educationDetails,
                  previousCompany: employee.previousCompany,
                  previousExperience: employee.previousExperience,
                  totalExperience: employee.totalExperience,
                  skills: employee.skills,
                  emergencyContactName: employee.emergencyContactName,
                  emergencyContactPhone: employee.emergencyContactPhone,
                  emergencyContactRelation: employee.emergencyContactRelation,
                  bankName: employee.bankName,
                  accountHolderName: employee.accountHolderName,
                  ifscCode: employee.ifscCode,
                  branch: employee.branch,
                  sameAsPermanent: employee.sameAsPermanent,
                  presentHouse: employee.presentHouse,
                  presentStreet: employee.presentStreet,
                  presentArea: employee.presentArea,
                  presentVillage: employee.presentVillage,
                  presentCity: employee.presentCity,
                  presentDistrict: employee.presentDistrict,
                  presentState: employee.presentState,
                  presentPincode: employee.presentPincode,
                  presentCountry: employee.presentCountry,
                  presentLatitude: employee.presentLatitude,
                  presentLongitude: employee.presentLongitude,
                  presentPlaceId: employee.presentPlaceId,
                  permanentHouse: employee.permanentHouse,
                  permanentStreet: employee.permanentStreet,
                  permanentArea: employee.permanentArea,
                  permanentVillage: employee.permanentVillage,
                  permanentCity: employee.permanentCity,
                  permanentDistrict: employee.permanentDistrict,
                  permanentState: employee.permanentState,
                  permanentPincode: employee.permanentPincode,
                  permanentCountry: employee.permanentCountry,
                  permanentLatitude: employee.permanentLatitude,
                  permanentLongitude: employee.permanentLongitude,
                  permanentPlaceId: employee.permanentPlaceId,
                }}
                options={options}
                statuses={statuses}
                canEdit={canEdit}
                canStatus={can(user, "employees.status")}
                canDelete={can(user, "employees.delete")}
                editableSections={[...sections.edit]}
              />
            </div>
          </div>

          <dl className="mt-5 grid gap-3 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-5">
            <InfoItem icon={Phone} label="Mobile" value={employee.mobile} />
            <InfoItem icon={Mail} label="Email" value={employee.email ?? "—"} />
            <InfoItem icon={MapPin} label="Location (Showroom)" value={employee.location ? `${employee.location.code} — ${employee.location.name}` : "—"} />
            <InfoItem icon={CalendarDays} label="Joined Date" value={formatDate(employee.joiningDate)} />
            <InfoItem icon={Clock} label="Work Experience (BSC)" value={calculateExactExperience(employee.joiningDate).formatted} />
          </dl>
        </div>
      </div>

      {/* 9 Profile Tabs */}
      <Tabs defaultValue={defaultTab}>
        <div className="card overflow-hidden">
          <TabsList className="flex flex-wrap border-b border-slate-200 bg-slate-50/80 p-1">
            {showTab.personal ? <TabsTrigger value="personal">1. Personal Information</TabsTrigger> : null}
            {showTab.contact ? <TabsTrigger value="contact">2. Contact Information</TabsTrigger> : null}
            {showTab.employment ? <TabsTrigger value="employment">3. Employment Information</TabsTrigger> : null}
            {showTab.organization ? <TabsTrigger value="organization">4. Department & Section</TabsTrigger> : null}
            {showTab.documents ? <TabsTrigger value="documents">5. Employee Documents ({currentDocs.length})</TabsTrigger> : null}
            {showTab.pfEsi ? <TabsTrigger value="pfEsi">6. PF & ESI Details</TabsTrigger> : null}
            {showTab.bank ? <TabsTrigger value="bank">7. Bank Details</TabsTrigger> : null}
            {showTab.idCard ? <TabsTrigger value="idCard">8. Employee ID Card</TabsTrigger> : null}
            {showTab.activity ? <TabsTrigger value="activity">9. Activity History</TabsTrigger> : null}
            {showTab.additional ? <TabsTrigger value="additional">10. Additional Information</TabsTrigger> : null}
            {showTab.loans ? <TabsTrigger value="loans">11. Loan Details</TabsTrigger> : null}
            <TabsTrigger value="birthday">🎂 Birthday Wishes</TabsTrigger>
            <TabsTrigger value="images">🖼️ Image Gallery</TabsTrigger>
          </TabsList>

          {/* Tab 1: Personal Information */}
          <TabsContent value="personal" className="p-6">
            <div className="mb-4">
              <h2 className="text-base font-semibold text-slate-900">Personal Information</h2>
              <p className="text-xs text-slate-500">Identity, family and biographical details stored in the employee master record.</p>
            </div>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <Item label="Employee Full Name" value={employee.fullName} />
              <Item
                label={employee.guardianRelation === "HUSBAND" ? "Husband Name" : "Father Name"}
                value={employee.fatherName}
              />
              <Item label="Date of Birth" value={formatDate(employee.dateOfBirth)} />
              <Item label="Gender" value={employee.gender ? titleCase(employee.gender) : "—"} />
              <Item label="Blood Group" value={employee.bloodGroup ?? "—"} />
              <Item label="Marital Status" value={employee.maritalStatus ? titleCase(employee.maritalStatus) : "—"} />
              <Item label="Registration Reference" value={employee.registration?.referenceNo ?? "Direct HR Entry"} />
              <Item label="Record Created On" value={formatDateTime(employee.createdAt)} />
            </div>
          </TabsContent>

          {/* Tab 2: Contact Information */}
          <TabsContent value="contact" className="p-6">
            <div className="mb-4">
              <h2 className="text-base font-semibold text-slate-900">Contact & Address Information</h2>
              <p className="text-xs text-slate-500">Phone numbers, email addresses, emergency contacts, and residential addresses.</p>
            </div>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <Item label="Primary Mobile" value={employee.mobile} />
              <Item label="Alternate Mobile" value={employee.altMobile ?? "—"} />
              <Item label="Official / Personal Email" value={employee.email ?? "—"} />
            </div>

            <div className="mt-6 border-t border-slate-100 pt-5">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Emergency Contact Details</h3>
              <div className="grid gap-5 sm:grid-cols-3">
                <Item label="Contact Name" value={employee.emergencyContactName ?? "—"} />
                <Item label="Contact Number" value={employee.emergencyContactPhone ?? "—"} />
                <Item label="Relationship" value={employee.emergencyContactRelation ?? "—"} />
              </div>
            </div>

            <div className="mt-6 border-t border-slate-100 pt-5">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Residential Addresses</h3>
              <div className="grid gap-5 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-brand-700">Permanent Address</span>
                    <Badge tone="slate">Native</Badge>
                  </div>
                  <p className="text-sm font-medium text-slate-800">
                    {composeAddress(readAddress(employee as unknown as Record<string, unknown>, "permanent")) || employee.permanentAddress || "No permanent address on file"}
                  </p>
                  <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-500 border-t border-slate-100 pt-2">
                    <div><span className="text-slate-400">District:</span> {employee.district ?? "—"}</div>
                    <div><span className="text-slate-400">State:</span> {employee.state ?? "—"}</div>
                    <div><span className="text-slate-400">PIN Code:</span> {employee.pincode ?? "—"}</div>
                    <div><span className="text-slate-400">Country:</span> {employee.permanentCountry ?? "India"}</div>
                  </dl>
                </div>

                <div className="rounded-lg border border-slate-200 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-brand-700">Present Address</span>
                    {employee.sameAsPermanent ? <Badge tone="green">Same as permanent</Badge> : <Badge tone="amber">Current</Badge>}
                  </div>
                  <p className="text-sm font-medium text-slate-800">
                    {composeAddress(readAddress(employee as unknown as Record<string, unknown>, "present")) || employee.currentAddress || "No present address on file"}
                  </p>
                  <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-500 border-t border-slate-100 pt-2">
                    <div><span className="text-slate-400">City / Village:</span> {employee.presentCity || employee.presentVillage || "—"}</div>
                    <div><span className="text-slate-400">District:</span> {employee.presentDistrict || employee.district || "—"}</div>
                    <div><span className="text-slate-400">State:</span> {employee.presentState || employee.state || "—"}</div>
                    <div><span className="text-slate-400">PIN Code:</span> {employee.presentPincode || employee.pincode || "—"}</div>
                  </dl>
                </div>
              </div>
            </div>
          </TabsContent>

          {/* Tab 3: Employment Information */}
          <TabsContent value="employment" className="p-6">
            <div className="mb-4">
              <h2 className="text-base font-semibold text-slate-900">Employment Details & Qualifications</h2>
              <p className="text-xs text-slate-500">Designation, employment type, reporting manager, qualification, and previous work experience.</p>
            </div>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <Item label="Employee ID" value={employee.employeeCode} />
              <Item label="Employment Status" value={employee.status.name} />
              <Item label="Designation" value={employee.designation?.name ?? "—"} />
              <Item label="Employment Type" value={employee.employmentType?.name ?? "—"} />
              <Item label="Joining Date" value={formatDate(employee.joiningDate)} />
              <Item label="Work Experience (BSC)" value={calculateExactExperience(employee.joiningDate).formatted} />
              <Item label="Reporting Manager" value={employee.reportingManager?.name ?? "—"} />
            </div>
          </TabsContent>

          <TabsContent value="additional" className="p-6">
            <h2 className="mb-4 text-base font-semibold">Additional Information</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Item label="Highest Qualification" value={employee.highestQualification ?? "—"} />
              <Item label="Total Experience" value={employee.totalExperience ?? "—"} />
              <Item label="Previous Company" value={employee.previousCompany ?? "—"} />
              <Item label="Previous Experience" value={employee.previousExperience ?? "—"} />
              <Item label="Skills & Competencies" value={employee.skills ?? "—"} className="sm:col-span-2 lg:col-span-3" />
              <Item label="Education Details" value={employee.educationDetails ?? "—"} className="sm:col-span-2 lg:col-span-3" />
            </div>
          </TabsContent>

          {/* Birthday Wishes Tab */}
          <TabsContent value="birthday" className="p-6">
            <div className="mb-4">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <span className="text-xl">🎂</span> Birthday Wishes
              </h2>
              <p className="text-xs text-slate-500">Send and view birthday wishes for this employee.</p>
            </div>
            <BirthdayWishes
              employeeId={employee.id}
              employeeName={employee.fullName}
              canSend={can(user, "employees.edit")}
            />
          </TabsContent>

          {/* Universal Image Gallery Tab */}
          <TabsContent value="images" className="p-6">
            <UniversalImageManager
              moduleName="employees"
              recordId={String(employee.id)}
              canEdit={canEdit}
            />
          </TabsContent>

          {/* Loans Tab */}
          {showTab.loans && (
            <TabsContent value="loans" className="p-6">
              <LoanDetails employeeId={employee.id} permissions={user.permissions} />
            </TabsContent>
          )}

          {/* Tab 4: Department & Section */}
          <TabsContent value="organization" className="p-6">
            <div className="mb-4">
              <h2 className="text-base font-semibold text-slate-900">Department, Section & Location</h2>
              <p className="text-xs text-slate-500">Location, department, section, and transfer history.</p>
            </div>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <Item label="Location" value={employee.location ? `${employee.location.code} — ${employee.location.name}` : "—"} />
              <Item label="Location Code" value={employee.location?.code ?? "—"} />
              <Item label="Department" value={employee.department?.name ?? "—"} />
              <Item label="Section" value={employee.section?.name ?? "—"} />
              <Item label="Subsection" value={employee.subsection?.name ?? "—"} />
            </div>

            <div className="mt-6 border-t border-slate-100 pt-5">
              <h3 className="text-sm font-semibold text-slate-900">Department & Section Transfer History</h3>
              {employee.assignmentHistory.length ? (
                <ul className="mt-3 space-y-3">
                  {employee.assignmentHistory.map((entry: AssignmentHistoryRow) => (
                    <li key={entry.id} className="rounded-lg border border-slate-200 px-4 py-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold text-slate-800">
                          {entry.fromPath ?? "Unassigned"} → <span className="text-brand-700">{entry.toPath ?? "Unassigned"}</span>
                        </p>
                        <span className="text-xs text-slate-500">{formatDateTime(entry.effectiveAt)}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {entry.changedBy ? `Authorised by ${entry.changedBy.name}` : "System event"}
                        {entry.reason ? ` · Reason: ${entry.reason}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-slate-500">No organizational transfers recorded for this employee.</p>
              )}
            </div>
          </TabsContent>

          {/* Tab 5: Employee Documents */}
          <TabsContent value="documents" className="p-6">
            <DocumentsPanel
              employeeId={employee.id}
              categories={categories}
              permissions={{
                upload: can(user, "documents.upload"),
                verify: can(user, "documents.verify"),
                delete: can(user, "documents.delete"),
                download: can(user, "documents.download"),
              }}
              documents={employee.documents.map((d: EmployeeDocumentDbRow) => ({
                id: d.id,
                title: d.title,
                description: d.description,
                fileName: d.fileName,
                mimeType: d.mimeType,
                size: d.size,
                version: d.version,
                versionGroupId: d.versionGroupId,
                isCurrent: d.isCurrent,
                verificationStatus: d.verificationStatus,
                hrRemarks: d.hrRemarks,
                uploadedAt: d.uploadedAt.toISOString(),
                uploadedBy: d.uploadedBy,
                verifiedBy: d.verifiedBy,
                category: d.category,
              }))}
            />
          </TabsContent>

          {/* Tab 6: PF & ESI Details */}
          <TabsContent value="pfEsi" className="p-6">
            <div className="mb-4">
              <h2 className="text-base font-semibold text-slate-900">Provident Fund (PF) & Employee State Insurance (ESI) Details</h2>
              <p className="text-xs text-slate-500">Statutory records, UAN, Member ID, contribution rates, and compliance verification.</p>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              {/* PF Details */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-brand-600" />
                    <h3 className="font-semibold text-slate-900">Employees&apos; Provident Fund (EPF)</h3>
                  </div>
                  <Badge tone={employee.pfDetail?.verificationStatus === "VERIFIED" ? "green" : "amber"}>
                    {employee.pfDetail?.verificationStatus ?? "RECORDED"}
                  </Badge>
                </div>
                <div className="mt-4 grid gap-4 sm:grid-cols-2 text-sm">
                  <Item label="UAN Number" value={employee.uanNumber || employee.pfDetail?.uanNumber || "—"} />
                  <Item label="PF Member ID" value={employee.pfMemberId || employee.pfDetail?.pfMemberId || "—"} />
                  <Item label="Registration Date" value={formatDate(employee.pfDetail?.registrationDate)} />
                  <Item label="Employee Contribution" value={`${employee.pfDetail?.employeeContributionRate ?? 12}%`} />
                  <Item label="Employer Contribution" value={`${employee.pfDetail?.employerContributionRate ?? 12}%`} />
                  <Item label="Nomination Status" value={employee.pfDetail?.nominationStatus ?? "PENDING"} />
                  <Item label="Nominee Name" value={employee.pfDetail?.nomineeName ?? "—"} />
                  <Item label="Nominee Relationship" value={employee.pfDetail?.nomineeRelation ?? "—"} />
                  <Item label="Nominee Share" value={employee.pfDetail?.nomineePercentage ? `${employee.pfDetail.nomineePercentage}%` : "—"} />
                  <Item label="Verified By" value={employee.pfDetail?.verifiedBy?.name ?? "Pending HR Verification"} />
                </div>
              </div>

              {/* ESI Details */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-brand-600" />
                    <h3 className="font-semibold text-slate-900">Employees&apos; State Insurance (ESIC)</h3>
                  </div>
                  <Badge tone={employee.esiDetail?.verificationStatus === "VERIFIED" ? "green" : "amber"}>
                    {employee.esiDetail?.verificationStatus ?? "RECORDED"}
                  </Badge>
                </div>
                <div className="mt-4 grid gap-4 sm:grid-cols-2 text-sm">
                  <Item label="ESIC Insurance Number" value={employee.esicNumber || employee.esiDetail?.esicNumber || "—"} />
                  <Item label="Eligibility" value={employee.esiDetail?.isEligible !== false ? "Eligible" : "Not Applicable"} />
                  <Item label="Registration Date" value={formatDate(employee.esiDetail?.registrationDate)} />
                  <Item label="Employee Contribution" value={`${employee.esiDetail?.employeeContributionRate ?? 0.75}%`} />
                  <Item label="Employer Contribution" value={`${employee.esiDetail?.employerContributionRate ?? 3.25}%`} />
                  <Item label="IP Number" value={employee.esiDetail?.ipNumber ?? "—"} />
                  <Item label="Assigned Dispensary" value={employee.esiDetail?.dispensary ?? "—"} className="sm:col-span-2" />
                  <Item label="Verified By" value={employee.esiDetail?.verifiedBy?.name ?? "Pending HR Verification"} className="sm:col-span-2" />
                </div>
              </div>
            </div>
          </TabsContent>

          {/* Tab 7: Bank Details */}
          <TabsContent value="bank" className="p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Bank Account & Statutory Identification</h2>
                <p className="text-xs text-slate-500">Bank accounts, Aadhaar and PAN numbers are encrypted at rest with AES-256-GCM.</p>
              </div>
              {canEditSensitive ? <SensitiveReveal employeeId={employee.id} /> : <Badge tone="slate">Masked for your role</Badge>}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-5 w-5 text-brand-600" />
                  <h3 className="font-semibold text-slate-900">Salary Bank Account</h3>
                </div>
                <Badge tone={employee.bankDetail?.verificationStatus === "VERIFIED" ? "green" : "amber"}>
                  {employee.bankDetail?.verificationStatus ?? "RECORDED"}
                </Badge>
              </div>

              <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                <Item label="Bank Name" value={employee.bankName || employee.bankDetail?.bankName || "—"} />
                <Item label="Account Holder Name" value={employee.accountHolderName || employee.bankDetail?.accountHolderName || "—"} />
                <Item label="Account Number" value={employee.bankDetail?.accountNumberMasked || maskAccount(decryptSecret(employee.accountNumberEnc)) || "—"} />
                <Item label="IFSC Code" value={employee.ifscCode || employee.bankDetail?.ifscCode || "—"} />
                <Item label="Branch" value={employee.branch || employee.bankDetail?.branchName || "—"} />
                <Item label="Account Type" value={employee.bankDetail?.accountType ?? "SAVINGS"} />
                <Item label="Aadhaar Number" value={maskAadhaar(decryptSecret(employee.aadhaarEnc)) || "—"} />
                <Item label="PAN Card Number" value={maskPan(decryptSecret(employee.panEnc)) || "—"} />
                <Item label="Bank Verified By" value={employee.bankDetail?.verifiedBy?.name ?? "Pending HR Verification"} />
              </div>
            </div>
          </TabsContent>

          {/* Tab 8: Employee ID Card */}
          <TabsContent value="idCard" className="p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Employee Identity Card & QR Code</h2>
                <p className="text-xs text-slate-500">Official digital identity card with QR verification code and BSC Textiles branding.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {activeQr ? (
                  <>
                    <a
                      href={`/api/employees/${employee.id}/qr?download=1`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" /> Download QR Code (PNG)
                    </a>
                    {can(user, "qr.print") ? (
                    <Link
                      href={`/dashboard/employees/${employee.id}/card`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-brand-600 bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                    >
                      <IdCard className="h-3.5 w-3.5" /> Open ID Card Studio (Front, Back & Lanyards)
                    </Link>
                    ) : null}
                    {can(user, "qr.print") ? (
                    <a
                      href={`/api/employees/${employee.id}/qr-card`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
                    >
                      <Printer className="h-3.5 w-3.5" /> Print ID Card (PDF)
                    </a>
                    ) : null}
                  </>
                ) : null}
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
              {/* ID Card Visual Preview */}
              <div className="mx-auto w-full max-w-[340px] overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-lg">
                {/* ID Card Front Header */}
                <div className="bg-gradient-to-r from-brand-900 to-brand-700 px-5 py-4 text-center text-white">
                  <p className="text-[10px] font-bold tracking-widest text-brand-200 uppercase">BSC TEXTILES PVT LTD</p>
                  <p className="text-sm font-extrabold tracking-wide">EMPLOYEE IDENTITY CARD</p>
                  <p className="text-[10px] text-brand-100">{employee.location?.name ?? "BSC Store"}</p>
                </div>

                <div className="p-5 text-center">
                  <div className="mx-auto h-32 w-28 overflow-hidden rounded-xl border-2 border-brand-600 bg-slate-50 shadow">
                    {employee.photoPath ? (
                       
                      <img
                        src={`/api/employees/${employee.id}/photo?t=${Date.now()}`}
                        alt={employee.fullName}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-brand-50 text-2xl font-bold text-brand-700">
                        {initials(employee.fullName)}
                      </div>
                    )}
                  </div>

                  <h3 className="mt-3 text-lg font-bold text-slate-900">{employee.fullName}</h3>
                  <p className="text-xs font-semibold text-brand-700">{employee.designation?.name ?? "Employee"}</p>
                  <p className="mt-1 font-mono text-xs font-bold text-slate-800 bg-slate-100 inline-block px-2.5 py-0.5 rounded border border-slate-200">
                    ID: {employee.employeeCode}
                  </p>

                  <div className="mt-4 border-t border-slate-100 pt-3 text-left text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-500">
                        {employee.guardianRelation === "HUSBAND" ? "Husband Name:" : "Father Name:"}
                      </span>
                      <span className="font-medium text-slate-800">{employee.fatherName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Department:</span>
                      <span className="font-medium text-slate-800">{employee.department?.name ?? "—"}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Section:</span>
                      <span className="font-medium text-slate-800">{employee.section?.name ?? "—"}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Blood Group:</span>
                      <span className="font-semibold text-red-600">{employee.bloodGroup ?? "—"}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Joining Date:</span>
                      <span className="font-medium text-slate-800">{formatDate(employee.joiningDate)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Emergency Phone:</span>
                      <span className="font-medium text-slate-800">{employee.emergencyContactPhone || employee.mobile}</span>
                    </div>
                  </div>

                  {activeQr ? (
                    <div className="mt-4 flex flex-col items-center border-t border-slate-100 pt-3">
                      <img
                        src={`/api/employees/${employee.id}/qr?s=130`}
                        alt={`QR code for ${employee.employeeCode}`}
                        className="h-24 w-24 rounded border border-slate-200 p-1 bg-white"
                      />
                      <p className="mt-1 text-[10px] text-slate-400 font-mono">Scan to verify employee identity</p>
                    </div>
                  ) : (
                    <div className="mt-4 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">
                      QR code not generated yet.
                    </div>
                  )}
                </div>

                <div className="bg-slate-100 px-4 py-2 text-center text-[10px] text-slate-500">
                  Property of BSC Textiles Pvt Ltd · If found, please return to HQ.
                </div>
              </div>

              {/* QR Management and Information */}
              <div>
                <QrPanel
                  employeeId={employee.id}
                  employeeCode={employee.employeeCode}
                  hasActiveQr={employee.qrTokens.length > 0}
                  canManage={can(user, "qr.manage")}
                />
              </div>
            </div>
          </TabsContent>

          {/* Tab 9: Activity History */}
          <TabsContent value="activity" className="space-y-6 p-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Employee Lifecycle &amp; Audit Trail</h2>
              <p className="text-xs text-slate-500">Interactive workflow diagram, seconds-precision activity timeline (IST), and immutable audit history.</p>
            </div>
            <LifecycleDetail
              subject={{ employeeId: employee.id }}
              perms={{
                approve: can(user, "lifecycle.approve"),
                issue: can(user, "lifecycle.issue"),
                manage: can(user, "lifecycle.manage"),
                print: can(user, "qr.print"),
                viewAudit: can(user, "audit_trail.view"),
              }}
            />
            {employee.activityLogs.length ? (
              <div className="border-t border-slate-200 pt-5">
                <h3 className="mb-3 text-sm font-semibold text-slate-800">Legacy Activity Log</h3>
                <ol className="relative space-y-4 border-l border-slate-200 pl-5">
                  {employee.activityLogs.map((log: ActivityLogRow) => (
                    <li key={log.id} className="relative">
                      <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-brand-600" />
                      <p className="text-sm font-semibold text-slate-800">{titleCase(log.action)}</p>
                      {log.details ? <p className="text-sm text-slate-600">{log.details}</p> : null}
                      <p className="text-xs text-slate-400">
                        {formatDateTime(log.createdAt)} {log.actor ? `· by ${log.actor.name}` : "· System"}
                      </p>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </TabsContent>
        </div>
      </Tabs>

      <div className="flex flex-wrap gap-2 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1">
          <Building2 className="h-3.5 w-3.5" /> {employee.location?.name ?? "Unassigned location"}
        </span>
        <span className="inline-flex items-center gap-1">
          <FileText className="h-3.5 w-3.5" /> Record created {formatDate(employee.createdAt)}
        </span>
      </div>
    </div>
  );
}

function InfoItem({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="mt-0.5 h-4 w-4 text-slate-400" />
      <div>
        <dt className="text-xs text-slate-500">{label}</dt>
        <dd className="font-medium text-slate-800">{value}</dd>
      </div>
    </div>
  );
}

function Item({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-slate-800">{value}</dd>
    </div>
  );
}
