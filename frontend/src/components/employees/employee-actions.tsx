"use client";

import { Children, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DeleteConfirmDialog } from "@/components/ui/delete-confirm-dialog";
import { ComboSelect } from "@/components/ui/combo-select";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { AddressSection } from "@/components/registration/address-section";
import { useI18n } from "@/components/i18n/i18n-provider";
import {
  ADDRESS_KEYS,
  addressField,
  composeAddress,
  readAddress,
  writeAddress,
} from "@/lib/address";
import { localizedName } from "@/lib/i18n/dictionary";
import type { RegistrationOptions } from "@/lib/registration-options";

export type EmployeeEditable = {
  id: number;
  employeeCode?: string;
  fullName: string;
  guardianRelation?: string | null;
  fatherName: string;
  dateOfBirth: string | null;
  gender: string | null;
  mobile: string;
  altMobile: string | null;
  email: string | null;
  bloodGroup: string | null;
  maritalStatus: string | null;
  currentAddress: string;
  permanentAddress: string | null;
  state: string | null;
  district: string | null;
  pincode: string | null;
  departmentId: number | null;
  sectionId: number | null;
  subsectionId: number | null;
  floorId: number | null;
  designationId: number | null;
  locationId: number | null;
  employmentTypeId: number | null;
  reportingManagerId: number | null;
  joiningDate: string | null;
  assignedFloor: string | null;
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
  ifscCode: string | null;
  branch: string | null;
  sameAsPermanent: boolean;
  presentHouse: string | null;
  presentStreet: string | null;
  presentArea: string | null;
  presentVillage: string | null;
  presentCity: string | null;
  presentDistrict: string | null;
  presentState: string | null;
  presentPincode: string | null;
  presentCountry: string | null;
  presentLatitude: number | null;
  presentLongitude: number | null;
  presentPlaceId: string | null;
  permanentHouse: string | null;
  permanentStreet: string | null;
  permanentArea: string | null;
  permanentVillage: string | null;
  permanentCity: string | null;
  permanentDistrict: string | null;
  permanentState: string | null;
  permanentPincode: string | null;
  permanentCountry: string | null;
  permanentLatitude: number | null;
  permanentLongitude: number | null;
  permanentPlaceId: string | null;
};

export type EditOptions = RegistrationOptions;

function initialForm(employee: EmployeeEditable): Record<string, string> {
  const text = (value: string | number | null | undefined) => (value === null || value === undefined ? "" : String(value));
  const form: Record<string, string> = {
    employeeCode: employee.employeeCode ?? "",
    fullName: employee.fullName,
    guardianRelation: employee.guardianRelation === "HUSBAND" ? "HUSBAND" : "FATHER",
    fatherName: employee.fatherName,
    dateOfBirth: employee.dateOfBirth?.slice(0, 10) ?? "",
    gender: employee.gender ?? "",
    mobile: employee.mobile,
    altMobile: text(employee.altMobile),
    email: text(employee.email),
    bloodGroup: text(employee.bloodGroup),
    maritalStatus: employee.maritalStatus ?? "",
    currentAddress: employee.currentAddress,
    permanentAddress: text(employee.permanentAddress),
    state: text(employee.state),
    district: text(employee.district),
    pincode: text(employee.pincode),
    departmentId: text(employee.departmentId),
    sectionId: text(employee.sectionId),
    subsectionId: text(employee.subsectionId),
    floorId: text(employee.floorId),
    designationId: text(employee.designationId),
    locationId: text(employee.locationId),
    employmentTypeId: text(employee.employmentTypeId),
    reportingManagerId: text(employee.reportingManagerId),
    joiningDate: employee.joiningDate?.slice(0, 10) ?? "",
    assignedFloor: text(employee.assignedFloor),
    highestQualification: text(employee.highestQualification),
    educationDetails: text(employee.educationDetails),
    previousCompany: text(employee.previousCompany),
    previousExperience: text(employee.previousExperience),
    totalExperience: text(employee.totalExperience),
    skills: text(employee.skills),
    emergencyContactName: text(employee.emergencyContactName),
    emergencyContactPhone: text(employee.emergencyContactPhone),
    emergencyContactRelation: text(employee.emergencyContactRelation),
    bankName: text(employee.bankName),
    accountHolderName: text(employee.accountHolderName),
    ifscCode: text(employee.ifscCode),
    branch: text(employee.branch),
    accountNumber: "",
    aadhaarNumber: "",
    panNumber: "",
    sameAsPermanent: employee.sameAsPermanent ? "true" : "",
  };
  for (const prefix of ["present", "permanent"] as const) {
    for (const key of ADDRESS_KEYS) {
      const value = (employee as unknown as Record<string, unknown>)[addressField(prefix, key)];
      form[addressField(prefix, key)] = value === null || value === undefined ? "" : String(value);
    }
  }
  return form;
}

export function EmployeeActions({
  employee,
  options,
  statuses,
  canEdit,
  canStatus,
  canDelete = false,
  editableSections,
}: {
  employee: EmployeeEditable;
  options: EditOptions;
  statuses: { code: string; name: string }[];
  canEdit: boolean;
  canStatus: boolean;
  canDelete?: boolean;
  /** Profile sections this user may edit; fields of other sections are hidden (the server also ignores them). */
  editableSections?: string[];
}) {
  const canEditSection = (key: string) => !editableSections || editableSections.includes(key);
  const router = useRouter();
  const { t, locale } = useI18n();
  const [editOpen, setEditOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [remarks, setRemarks] = useState("");
  const [photoLoading, setPhotoLoading] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<Record<string, string>>(() => initialForm(employee));

  function set(name: string, value: string) {
    setForm((previous) => ({ ...previous, [name]: value }));
  }

  function apply(updates: Record<string, string>) {
    setForm((previous) => ({ ...previous, ...updates }));
  }

  const permanentSignature = ADDRESS_KEYS.map((key) => form[addressField("permanent", key)] ?? "").join("|");

  useEffect(() => {
    if (form.sameAsPermanent !== "true") return;
    setForm((previous) => {
      const permanent = readAddress(previous, "permanent");
      const line = composeAddress(permanent);
      return {
        ...previous,
        ...writeAddress("present", permanent),
        ...(line ? { currentAddress: line } : {}),
      };
    });
  }, [form.sameAsPermanent, permanentSignature]);

  const storeId = form.locationId ? Number(form.locationId) : null;
  const departmentId = form.departmentId ? Number(form.departmentId) : null;
  const sectionId = form.sectionId ? Number(form.sectionId) : null;

  const departments = useMemo(
    () => options.departments.filter((item) => !item.storeId || !storeId || item.storeId === storeId),
    [options.departments, storeId],
  );
  const sections = useMemo(
    () => options.sections.filter((item) => !departmentId || item.departmentId === departmentId),
    [options.sections, departmentId],
  );
  const subsections = useMemo(
    () => options.subsections.filter((item) => !sectionId || item.sectionId === sectionId),
    [options.subsections, sectionId],
  );

  function changeStore(value: string) {
    setForm((previous: Record<string, string>) => {
      const next: Record<string, string> = { ...previous, locationId: value, floorId: "" };
      const department = options.departments.find((item) => String(item.id) === next.departmentId);
      if (department?.storeId && String(department.storeId) !== value) {
        next.departmentId = "";
        next.sectionId = "";
        next.subsectionId = "";
      }
      return next;
    });
  }

  function changeDepartment(value: string) {
    setForm((previous: Record<string, string>) => {
      const next: Record<string, string> = { ...previous, departmentId: value, sectionId: "", subsectionId: "" };
      const department = options.departments.find((item) => String(item.id) === value);
      if (department?.storeId) next.locationId = String(department.storeId);
      if (department?.floorId) next.floorId = String(department.floorId);
      return next;
    });
  }

  async function saveEmployee() {
    setSaving(true);
    const payload: Record<string, unknown> = { ...form };
    for (const key of Object.keys(payload)) {
      if (payload[key] === "") delete payload[key];
    }
    const presentLine = composeAddress(readAddress(form, "present"));
    const permanentLine = composeAddress(readAddress(form, "permanent"));
    if (presentLine) payload.currentAddress = presentLine;
    if (permanentLine) payload.permanentAddress = permanentLine;
    payload.sameAsPermanent = form.sameAsPermanent === "true";

    const response = await fetch(`/api/employees/${employee.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify(payload),
    }).catch(() => null);
    const data = await response?.json().catch(() => ({}));
    setSaving(false);
    if (!response || !response.ok) {
      toast.error(data?.error ?? "Could not save changes", {
        description: data?.fieldErrors ? Object.values(data.fieldErrors).join(", ") : undefined,
      });
      return;
    }
    toast.success("Employee details updated");
    setEditOpen(false);
    router.refresh();
  }

  async function saveStatus() {
    if (!status) {
      toast.error("Select a status");
      return;
    }
    setSaving(true);
    const response = await fetch(`/api/employees/${employee.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "x-requested-with": "bsc-hrms" },
      body: JSON.stringify({ statusCode: status, remarks: remarks || undefined }),
    }).catch(() => null);
    const data = await response?.json().catch(() => ({}));
    setSaving(false);
    if (!response || !response.ok) {
      toast.error(data?.error ?? "Could not change status");
      return;
    }
    toast.success("Employee status updated");
    setStatusOpen(false);
    setRemarks("");
    router.refresh();
  }

  async function uploadPhoto(file: File) {
    setPhotoLoading(true);
    const body = new FormData();
    body.append("photo", file);
    const response = await fetch(`/api/employees/${employee.id}/photo`, {
      method: "POST",
      headers: { "x-requested-with": "bsc-hrms" },
      body,
    }).catch(() => null);
    const data = await response?.json().catch(() => ({}));
    setPhotoLoading(false);
    if (!response || !response.ok) {
      toast.error(data?.error ?? "Could not upload photograph");
      return;
    }
    toast.success("Photograph updated");
    router.refresh();
  }

  if (!canEdit && !canStatus && !canDelete) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {canEdit ? (
        <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
          <Pencil className="h-3.5 w-3.5" /> {t("action.edit")}
        </Button>
      ) : null}
      {canStatus ? (
        <Button size="sm" variant="outline" onClick={() => setStatusOpen(true)}>
          <RefreshCw className="h-3.5 w-3.5" /> {t("common.status")}
        </Button>
      ) : null}
      {canDelete ? (
        <Button
          size="sm"
          variant="outline"
          className="border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
          onClick={() => setDeleteOpen(true)}
        >
          <Trash2 className="h-3.5 w-3.5 text-rose-600" /> {t("action.delete")}
        </Button>
      ) : null}

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent title="Edit employee details" description={`${employee.fullName} — changes are logged in the audit trail.`} className="max-w-4xl">
          <div className="space-y-5">
            <EditSection title="Personal information">
              <Field label="Employee ID" hint="Unique business identifier (changes recorded in audit history)">
                <Input
                  value={form.employeeCode}
                  onChange={(event) => set("employeeCode", event.target.value.toUpperCase())}
                  className="font-mono font-bold uppercase"
                />
              </Field>
              <Field label="Full name" required>
                <Input className="uppercase" value={form.fullName} onChange={(event) => set("fullName", event.target.value.toUpperCase())} />
              </Field>
              {canEditSection("family") ? (
              <Field label="Father / Husband Name" required className="sm:col-span-2">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Select
                    value={form.guardianRelation || "FATHER"}
                    onChange={(event) => set("guardianRelation", event.target.value)}
                    className="sm:w-36"
                    aria-label="Relationship"
                  >
                    <option value="FATHER">Father</option>
                    <option value="HUSBAND">Husband</option>
                  </Select>
                  <Input
                    value={form.fatherName}
                    onChange={(event) => set("fatherName", event.target.value)}
                    placeholder={form.guardianRelation === "HUSBAND" ? "Enter husband name" : "Enter father name"}
                    className="flex-1"
                  />
                </div>
              </Field>
              ) : null}
              {canEditSection("personal") ? (
              <Field label="Date of birth">
                <Input type="date" value={form.dateOfBirth} onChange={(event) => set("dateOfBirth", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("personal") ? (
              <Field label="Gender">
                <Select value={form.gender} onChange={(event) => set("gender", event.target.value)}>
                  <option value="">Select</option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </Select>
              </Field>
              ) : null}
              {canEditSection("personal") ? (
              <Field label="Marital status">
                <Select value={form.maritalStatus} onChange={(event) => set("maritalStatus", event.target.value)}>
                  <option value="">Select</option>
                  <option value="SINGLE">Single</option>
                  <option value="MARRIED">Married</option>
                  <option value="DIVORCED">Divorced</option>
                  <option value="WIDOWED">Widowed</option>
                </Select>
              </Field>
              ) : null}
              {canEditSection("contact") ? (
              <Field label="Mobile" required>
                <Input value={form.mobile} onChange={(event) => set("mobile", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("contact") ? (
              <Field label="Alternate mobile">
                <Input value={form.altMobile} onChange={(event) => set("altMobile", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("contact") ? (
              <Field label="Email">
                <Input type="email" value={form.email} onChange={(event) => set("email", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("personal") ? (
              <Field label="Blood group">
                <Input value={form.bloodGroup} onChange={(event) => set("bloodGroup", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("contact") ? (
              <Field label="Emergency contact name">
                <Input value={form.emergencyContactName} onChange={(event) => set("emergencyContactName", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("contact") ? (
              <Field label="Emergency contact number">
                <Input value={form.emergencyContactPhone} onChange={(event) => set("emergencyContactPhone", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("contact") ? (
              <Field label="Relationship">
                <Input value={form.emergencyContactRelation} onChange={(event) => set("emergencyContactRelation", event.target.value)} />
              </Field>
              ) : null}
            </EditSection>

            {canEditSection("address") ? (
            <div className="grid gap-4">
              <AddressSection
                prefix="permanent"
                title={t("address.permanentTitle")}
                hint={t("address.permanentHint")}
                values={form}
                onChange={apply}
              />

              <label className="flex items-start gap-3 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-brand-300 text-brand-700"
                  checked={form.sameAsPermanent === "true"}
                  onChange={(event) => set("sameAsPermanent", event.target.checked ? "true" : "")}
                />
                <span>
                  <span className="font-medium">{t("address.sameAsPermanent")}</span>
                  <span className="mt-0.5 block text-xs text-brand-800">{t("address.synced")}</span>
                </span>
              </label>

              <AddressSection
                prefix="present"
                title={t("address.presentTitle")}
                hint={t("address.presentHint")}
                values={form}
                onChange={apply}
                disabled={form.sameAsPermanent === "true"}
                required
              />
            </div>
            ) : null}

            <EditSection title="Employment and organisation">
              {canEditSection("department") ? (
              <Field label={"Location"}>
                <ComboSelect
                  value={form.locationId ?? ""}
                  onChange={changeStore}
                  options={options.locations.map((item) => ({
                    value: String(item.id),
                    label: localizedName(item, locale),
                    hint: item.code,
                  }))}
                  emptyLabel="Select"
                  placeholder="Select"
                />
              </Field>
              ) : null}
              {canEditSection("department") ? (
              <Field label={t("registration.department")}>
                <ComboSelect
                  value={form.departmentId ?? ""}
                  onChange={changeDepartment}
                  options={departments.map((item) => ({ value: String(item.id), label: localizedName(item, locale) }))}
                  emptyLabel="Select"
                  placeholder="Select"
                />
              </Field>
              ) : null}
              {canEditSection("department") ? (
              <Field label={t("registration.sectionField")}>
                <ComboSelect
                  value={form.sectionId ?? ""}
                  onChange={(value) => setForm((previous) => ({ ...previous, sectionId: value, subsectionId: "" }))}
                  options={sections.map((item) => ({ value: String(item.id), label: item.name }))}
                  emptyLabel="Select"
                  placeholder={departmentId ? "Select" : "Select a department first"}
                  disabled={!departmentId}
                />
              </Field>
              ) : null}
              {canEditSection("department") ? (
              <Field label={t("registration.subsection")}>
                <ComboSelect
                  value={form.subsectionId ?? ""}
                  onChange={(value) => set("subsectionId", value)}
                  options={subsections.map((item) => ({ value: String(item.id), label: item.name }))}
                  emptyLabel="Select"
                  placeholder={sectionId ? "Select" : "Select a section first"}
                  disabled={!sectionId}
                />
              </Field>
              ) : null}
              {canEditSection("employment") ? (
              <Field label={t("registration.designation")}>
                <ComboSelect
                  value={form.designationId ?? ""}
                  onChange={(value) => set("designationId", value)}
                  options={options.designations.map((item) => ({ value: String(item.id), label: item.name }))}
                  emptyLabel="Select"
                  placeholder="Select"
                />
              </Field>
              ) : null}
              {canEditSection("employment") ? (
              <Field label={t("registration.employmentType")}>
                <Select value={form.employmentTypeId} onChange={(event) => set("employmentTypeId", event.target.value)}>
                  <option value="">Select</option>
                  {options.employmentTypes.map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </Select>
              </Field>
              ) : null}
              {canEditSection("employment") ? (
              <Field label={t("registration.manager")}>
                <ComboSelect
                  value={form.reportingManagerId ?? ""}
                  onChange={(value) => set("reportingManagerId", value)}
                  options={options.reportingManagers.map((item) => ({ value: String(item.id), label: item.name }))}
                  emptyLabel="Select"
                  placeholder="Select"
                />
              </Field>
              ) : null}
              {canEditSection("employment") ? (
              <Field label={t("registration.joiningDate")}>
                <Input type="date" value={form.joiningDate} onChange={(event) => set("joiningDate", event.target.value)} />
              </Field>
              ) : null}
            </EditSection>

            <EditSection title="Education, skills and bank (leave sensitive fields blank to keep existing values)">
              {canEditSection("additional") ? (
              <Field label="Highest qualification">
                <Input value={form.highestQualification} onChange={(event) => set("highestQualification", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("employment") ? (
              <Field label="Total experience">
                <Input value={form.totalExperience} onChange={(event) => set("totalExperience", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("employment") ? (
              <Field label="Previous company">
                <Input value={form.previousCompany} onChange={(event) => set("previousCompany", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("employment") ? (
              <Field label="Previous experience">
                <Input value={form.previousExperience} onChange={(event) => set("previousExperience", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("additional") ? (
              <Field label="Education details" className="sm:col-span-2">
                <Textarea value={form.educationDetails} onChange={(event) => set("educationDetails", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("additional") ? (
              <Field label="Skills" className="sm:col-span-2">
                <Textarea value={form.skills} onChange={(event) => set("skills", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("salary") ? (
              <Field label="Bank name">
                <Input value={form.bankName} onChange={(event) => set("bankName", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("salary") ? (
              <Field label="Account holder">
                <Input value={form.accountHolderName} onChange={(event) => set("accountHolderName", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("salary") ? (
              <Field label="Account number">
                <Input value={form.accountNumber} onChange={(event) => set("accountNumber", event.target.value)} placeholder="Enter to replace" />
              </Field>
              ) : null}
              {canEditSection("salary") ? (
              <Field label="IFSC">
                <Input value={form.ifscCode} onChange={(event) => set("ifscCode", event.target.value.toUpperCase())} />
              </Field>
              ) : null}
              {canEditSection("salary") ? (
              <Field label="Branch">
                <Input value={form.branch} onChange={(event) => set("branch", event.target.value)} />
              </Field>
              ) : null}
              {canEditSection("salary") ? (
              <Field label="Aadhaar number">
                <Input value={form.aadhaarNumber} onChange={(event) => set("aadhaarNumber", event.target.value.replace(/\D/g, ""))} maxLength={12} placeholder="Enter to replace" />
              </Field>
              ) : null}
              {canEditSection("salary") ? (
              <Field label="PAN number">
                <Input value={form.panNumber} onChange={(event) => set("panNumber", event.target.value.toUpperCase())} maxLength={10} placeholder="Enter to replace" />
              </Field>
              ) : null}
            </EditSection>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <Button variant="outline" onClick={() => setEditOpen(false)}>{t("action.cancel")}</Button>
              <Button onClick={saveEmployee} loading={saving}>{t("action.save")}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={statusOpen} onOpenChange={setStatusOpen}>
        <DialogContent title="Change employee status">
          <div className="space-y-4">
            <Field label="New status" required>
              <Select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">Select status</option>
                {statuses.map((item) => (
                  <option key={item.code} value={item.code}>{item.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Remarks">
              <Textarea className="min-h-[60px]" value={remarks} onChange={(event) => setRemarks(event.target.value)} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setStatusOpen(false)}>{t("action.cancel")}</Button>
              <Button onClick={saveStatus} loading={saving}>{t("action.save")}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <DeleteConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        recordType="Employee"
        recordName={employee.fullName}
        recordId={employee.employeeCode ?? employee.id}
        endpoint={`/api/employees/${employee.id}`}
        typedConfirmation={employee.employeeCode}
        consequences={["Profile, photographs, documents, QR codes and registration data are removed.","Loan, payroll and PF/ESI records are kept as legally required; if any exist the employee is anonymised instead."]}
        onDeleted={(data) => {
          if (data.mode === "ANONYMIZED") router.refresh();
          else {
            router.push("/dashboard/employees");
            router.refresh();
          }
        }}
      />
    </div>
  );
}

function EditSection({ title, children }: { title: string; children: React.ReactNode }) {
  if (!Children.toArray(children).length) return null;
  return (
    <div>
      <h3 className="mb-3 text-sm font-semibold text-slate-900">{title}</h3>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </div>
  );
}
