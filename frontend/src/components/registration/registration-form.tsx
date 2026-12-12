"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { auditedFetch, newTransactionId, reportClientEvent } from "@/lib/audit-client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Check,
  CircleAlert,
  ImagePlus,
  Loader2,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { ComboSelect } from "@/components/ui/combo-select";
import { AddressSection } from "@/components/registration/address-section";
import { useI18n } from "@/components/i18n/i18n-provider";
import { cn } from "@bsc/backend/lib/utils";
import { formatDate } from "@bsc/backend/lib/format";
import {
  ADDRESS_KEYS,
  addressField,
  composeAddress,
  readAddress,
  writeAddress,
  type AddressPrefix,
} from "@bsc/backend/lib/address";
import { localizedName } from "@bsc/backend/lib/i18n/dictionary";
import type { RegistrationOptions } from "@bsc/backend/lib/registration-options";

export type { RegistrationOptions };

type Values = Record<string, string>;
type Errors = Record<string, string>;

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

const FULL_STEP_KEYS = [
  "personal",
  "contact",
  "permanent",
  "present",
  "employment",
  "assignment",
  "documents",
  "additional",
  "review",
] as const;

type StepKey = (typeof FULL_STEP_KEYS)[number];

/**
 * The external employee request form collects six data-entry sections and then
 * goes straight to Review & Submit. Identification/bank documents and
 * additional (education/experience) details stay with HR, who capture them on
 * the employee profile from the dashboard after registration.
 */
const PUBLIC_STEP_KEYS: readonly StepKey[] = [
  "personal",
  "contact",
  "permanent",
  "present",
  "employment",
  "assignment",
  "review",
] as const;

/** Maps server field errors back to the section that owns the field. */
const STEP_FIELDS: Record<StepKey, string[]> = {
  personal: ["requestedEmployeeCode", "fullName", "guardianRelation", "fatherName", "dateOfBirth", "gender", "maritalStatus", "bloodGroup", "photo"],
  contact: ["mobile", "altMobile", "email", "emergencyContactName", "emergencyContactPhone", "emergencyContactRelation"],
  permanent: ["permanentHouse", "permanentStreet", "permanentArea", "permanentVillage", "permanentCity", "permanentDistrict", "permanentState", "permanentPincode", "permanentCountry"],
  present: ["presentHouse", "presentStreet", "presentArea", "presentVillage", "presentCity", "presentDistrict", "presentState", "presentPincode", "presentCountry", "currentAddress", "sameAsPermanent"],
  employment: ["designationId", "employmentTypeId", "reportingManagerId", "joiningDate", "requestedEmployeeCode"],
  assignment: ["locationId", "departmentId", "sectionId", "subsectionId"],
  documents: ["aadhaarNumber", "panNumber", "bankName", "accountHolderName", "accountNumber", "ifscCode", "branch"],
  additional: ["highestQualification", "totalExperience", "previousCompany", "previousExperience", "educationDetails", "skills"],
  review: ["declaration"],
};

const DRAFT_KEY = "bsc-registration-draft-v2";

export function RegistrationForm({
  options,
  mode = "public",
}: {
  options: RegistrationOptions;
  mode?: "public" | "hr";
}) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<Values>({});
  const [errors, setErrors] = useState<Errors>({});
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ referenceNo: string; message: string; id: number } | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const [showDraftNotice, setShowDraftNotice] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [idStatus, setIdStatus] = useState<{ available?: boolean; message?: string } | null>(null);
  const checkTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function checkCodeAvailability(code: string) {
    if (checkTimeoutRef.current) clearTimeout(checkTimeoutRef.current);
    if (!code || code.length < 2) {
      setIdStatus(null);
      return;
    }
    checkTimeoutRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/employees/check-id?code=${encodeURIComponent(code)}`);
        const data = await res.json();
        setIdStatus({ available: Boolean(data.available), message: data.message });
        if (!data.available) {
          setErrors((prev) => ({ ...prev, requestedEmployeeCode: data.message }));
        } else {
          setErrors((prev) => {
            const copy = { ...prev };
            delete copy.requestedEmployeeCode;
            return copy;
          });
        }
      } catch {
        /* ignore network error */
      }
    }, 400);
  }

  // The dashboard (HR) form keeps all nine steps; the external request form has six.
  const stepKeys: readonly StepKey[] = mode === "public" ? PUBLIC_STEP_KEYS : FULL_STEP_KEYS;
  const steps = stepKeys.map((key) => ({
    title: t(`registration.step.${key}`),
    description: t(`registration.step.${key}Desc`),
  }));
  const dataEntrySteps = stepKeys.filter((key) => key !== "review").length;
  const currentKey = stepKeys[step] ?? "review";
  // The external form counts only its six data-entry sections; the HR form keeps
  // its original nine-step counter (eight data-entry sections plus review).
  const sectionCount = mode === "public" ? dataEntrySteps : steps.length;
  const completion =
    mode === "public"
      ? dataEntrySteps === 0
        ? 0
        : Math.min(100, Math.round((Math.min(step + 1, dataEntrySteps) / dataEntrySteps) * 100))
      : Math.round(((step + 1) / steps.length) * 100);

  // Restore a text-only draft; photographs are never stored in the browser.
  // Audit: "registration initiated" when an HR user opens the internal form.
  const auditTxRef = useRef<string>("");
  useEffect(() => {
    if (mode !== "hr") return;
    auditTxRef.current = newTransactionId("REG");
    void reportClientEvent("REGISTRATION_FORM_OPENED", { transactionId: auditTxRef.current, details: "Internal registration form opened" });
  }, [mode]);

  useEffect(() => {
    if (mode !== "public") return;
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        setValues(JSON.parse(raw));
        setDraftRestored(true);
        setShowDraftNotice(true);
      }
    } catch {
      /* ignore corrupted drafts */
    }
  }, [mode]);

  useEffect(() => {
    if (mode !== "public" || !draftRestored || result) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(values));
      } catch {
        /* storage may be full or blocked */
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [values, draftRestored, mode, result]);

  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  // User drafts are continuously autosaved to localStorage for recovery without blocking site navigation.

  const permanentSignature = ADDRESS_KEYS.map((key) => values[addressField("permanent", key)] ?? "").join("|");

  // Keep the present address synchronised while "same as permanent" is ticked.
  useEffect(() => {
    if (values.sameAsPermanent !== "true") return;
    setValues((previous) => {
      const permanent = readAddress(previous, "permanent");
      const updates = writeAddress("present", permanent);
      const line = composeAddress(permanent);
      return {
        ...previous,
        ...updates,
        ...(line ? { currentAddress: line } : {}),
      };
    });
  }, [values.sameAsPermanent, permanentSignature]);

  const storeId = values.locationId ? Number(values.locationId) : null;
  const departmentId = values.departmentId ? Number(values.departmentId) : null;
  const sectionId = values.sectionId ? Number(values.sectionId) : null;

  const filteredDepartments = useMemo(
    () =>
      options.departments.filter(
        (department) => !department.storeId || !storeId || department.storeId === storeId,
      ),
    [options.departments, storeId],
  );
  const filteredSections = useMemo(
    () => options.sections.filter((section) => !departmentId || section.departmentId === departmentId),
    [options.sections, departmentId],
  );
  const filteredSubsections = useMemo(
    () => options.subsections.filter((subsection) => !sectionId || subsection.sectionId === sectionId),
    [options.subsections, sectionId],
  );

  function set(name: string, value: string) {
    setValues((previous) => ({ ...previous, [name]: value }));
    clearError(name);
  }

  function apply(updates: Record<string, string>) {
    setValues((previous) => ({ ...previous, ...updates }));
    setErrors((previous) => {
      let changed = false;
      const next = { ...previous };
      for (const key of Object.keys(updates)) {
        if (next[key]) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }

  function clearError(name: string) {
    setErrors((previous) => {
      if (!previous[name]) return previous;
      const next = { ...previous };
      delete next[name];
      return next;
    });
  }

  function changeStore(value: string) {
    setValues((previous: Values) => {
      const next: Values = { ...previous, locationId: value, floorId: "" };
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
    setValues((previous: Values) => {
      const next: Values = { ...previous, departmentId: value, sectionId: "", subsectionId: "" };
      if (!value) return next;
      const department = options.departments.find((item) => String(item.id) === value);
      if (department?.storeId) next.locationId = String(department.storeId);
      if (department?.floorId) next.floorId = String(department.floorId);
      return next;
    });
  }

  function changeSection(value: string) {
    setValues((previous: Values) => ({ ...previous, sectionId: value, subsectionId: "" } as Values));
  }

  function validateStep(index: number): boolean {
    const next: Errors = {};
    const key = stepKeys[index];

    if (key === "personal") {
      if (!values.requestedEmployeeCode?.trim() || values.requestedEmployeeCode.trim().length < 2) {
        next.requestedEmployeeCode = "Employee ID is required (e.g. BSC0004)";
      } else if (!/^[A-Z0-9][A-Z0-9-]{1,29}$/.test(values.requestedEmployeeCode.trim())) {
        next.requestedEmployeeCode = "Employee ID may only contain uppercase letters, numbers and hyphens";
      }
      if (!values.fullName?.trim() || values.fullName.trim().length < 2) next.fullName = t("registration.fullName") + " — " + t("common.required");
      if (!values.fatherName?.trim() || values.fatherName.trim().length < 2) {
        next.fatherName = (values.guardianRelation === "HUSBAND" ? "Husband Name" : "Father Name") + " — " + t("common.required");
      }
      if (!photo) next.photo = t("registration.photo") + " — " + t("common.required");
      if (!values.dateOfBirth?.trim()) {
        next.dateOfBirth = t("registration.dob") + " — " + t("common.required");
      } else {
        const dob = new Date(values.dateOfBirth);
        if (Number.isNaN(dob.getTime())) {
          next.dateOfBirth = "Please enter a valid Date of Birth";
        } else if (dob > new Date()) {
          next.dateOfBirth = "Date of Birth cannot be in the future";
        }
      }
    }

    if (key === "contact") {
      if (!/^(\+91[-]?)?[6-9]\d{9}$/.test(values.mobile?.trim() ?? "")) next.mobile = "Enter a valid 10-digit mobile number";
      if (values.altMobile && !/^(\+91[-]?)?[6-9]\d{9}$/.test(values.altMobile)) next.altMobile = "Enter a valid 10-digit mobile number";
      if (values.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.email)) next.email = "Enter a valid email address";
      if (values.emergencyContactPhone && !/^(\+91[-]?)?[6-9]\d{9}$/.test(values.emergencyContactPhone))
        next.emergencyContactPhone = "Enter a valid 10-digit mobile number";
    }

    if (key === "permanent" && values.permanentPincode && !/^\d{4,10}$/.test(values.permanentPincode)) {
      next.permanentPincode = "PIN code must be numeric";
    }

    if (key === "present") {
      if (values.sameAsPermanent !== "true") {
        if (!values.presentCity?.trim()) next.presentCity = t("registration.required");
        if (!values.presentState?.trim()) next.presentState = t("registration.required");
        if (!/^\d{6}$/.test(values.presentPincode ?? "")) next.presentPincode = "PIN code must be 6 digits";
      }
    }

    if (key === "employment" && values.joiningDate && new Date(values.joiningDate) > new Date()) {
      next.joiningDate = "Joining date cannot be in the future";
    }

    if (key === "documents") {
      if (values.aadhaarNumber && !/^\d{12}$/.test(values.aadhaarNumber.replace(/\s+/g, ""))) {
        next.aadhaarNumber = "Aadhaar number must be exactly 12 digits";
      }
      if (values.panNumber && !/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(values.panNumber.trim().toUpperCase())) {
        next.panNumber = "Enter a valid 10-character PAN (e.g. ABCDE1234F)";
      }
      if (values.ifscCode && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(values.ifscCode.trim().toUpperCase())) {
        next.ifscCode = "Enter a valid 11-character IFSC (e.g. SBIN0001234)";
      }
    }

    if (key === "review" && values.declaration !== "yes") next.declaration = t("registration.declaration");

    setErrors(next);
    if (Object.keys(next).length) {
      requestAnimationFrame(() => {
        const first = Object.keys(next)[0];
        document.querySelector<HTMLElement>(`[data-field="${first}"]`)?.scrollIntoView({ block: "center" });
      });
      return false;
    }
    return true;
  }

  function nextStep() {
    if (!validateStep(step)) return;
    setStep((current) => Math.min(steps.length - 1, current + 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function previousStep() {
    setStep((current) => Math.max(0, current - 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function onPhotoChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const allowed = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) {
      setErrors((previous) => ({ ...previous, photo: "Only JPG, PNG and WEBP images are allowed" }));
      event.target.value = "";
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setErrors((previous) => ({ ...previous, photo: "Photograph must be smaller than 15 MB" }));
      event.target.value = "";
      return;
    }
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
    clearError("photo");
  }

  function removePhoto() {
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhoto(null);
    setPhotoPreview(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function submit() {
    if (submitting) return;
    for (let index = 0; index < steps.length; index++) {
      if (!validateStep(index)) {
        setStep(index);
        return;
      }
    }
    if (!photo) {
      setStep(0);
      setErrors((previous) => ({ ...previous, photo: t("registration.photo") + " — " + t("common.required") }));
      return;
    }

    const present = readAddress(values, "present");
    const permanent = readAddress(values, "permanent");
    const presentLine = composeAddress(present);
    const permanentLine = composeAddress(permanent);

    setSubmitting(true);
    const form = new FormData();
    for (const [key, value] of Object.entries(values)) {
      if (value !== undefined && value !== null && String(value).trim() !== "") form.append(key, String(value).trim());
    }
    form.set("currentAddress", presentLine || values.currentAddress || "");
    if (permanentLine) form.set("permanentAddress", permanentLine);
    if (values.sameAsPermanent === "true") form.set("sameAsPermanent", "true");
    form.append("photo", photo);

    try {
      // HR submissions share the form's transaction ID (so "registration initiated"
      // links to the submission) and ask once for location consent.
      const response =
        mode === "hr"
          ? await auditedFetch(
              "/api/registrations",
              { method: "POST", body: form },
              { transactionId: auditTxRef.current, sensitive: true, purpose: "submit a new employee registration" },
            )
          : await fetch("/api/registrations", {
              method: "POST",
              headers: { "x-requested-with": "bsc-hrms" },
              body: form,
            });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (data.fieldErrors) {
          setErrors(data.fieldErrors);
          const firstField = Object.keys(data.fieldErrors)[0];
          const targetKey = (Object.keys(STEP_FIELDS) as StepKey[]).find((stepKey) =>
            firstField ? STEP_FIELDS[stepKey].includes(firstField) : false,
          );
          const targetStep = targetKey ? stepKeys.indexOf(targetKey) : -1;
          if (targetStep >= 0) setStep(targetStep);
        }
        toast.error(data.error ?? t("login.failed"));
        return;
      }
      localStorage.removeItem(DRAFT_KEY);
      setResult(data);
      toast.success(t("register.success"));
      if (mode === "hr") {
        router.push("/dashboard/registrations?status=PENDING");
        router.refresh();
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      toast.error(t("address.unavailable"));
    } finally {
      setSubmitting(false);
    }
  }

  const selectedDepartment = filteredDepartments.find((item) => String(item.id) === values.departmentId);
  const locationLabel = (id: string | undefined) => {
    const location = options.locations.find((item) => String(item.id) === id);
    return location ? `${location.code} — ${localizedName(location, locale)}` : "—";
  };

  const reviewRows: { label: string; value: string }[] = [
    { label: "Employee ID", value: values.requestedEmployeeCode ?? "—" },
    { label: t("registration.fullName"), value: values.fullName ?? "—" },
    {
      label: values.guardianRelation === "HUSBAND" ? "Husband Name" : "Father Name",
      value: values.fatherName ?? "—",
    },
    { label: t("registration.dob"), value: values.dateOfBirth ? formatDate(values.dateOfBirth) : "—" },
    { label: t("registration.gender"), value: values.gender || "—" },
    { label: t("registration.mobile"), value: values.mobile ?? "—" },
    { label: t("registration.email"), value: values.email || "—" },
    { label: t("address.permanentTitle"), value: composeAddress(readAddress(values, "permanent")) || "—" },
    { label: t("address.presentTitle"), value: composeAddress(readAddress(values, "present")) || "—" },
    { label: "Location", value: locationLabel(values.locationId) },
    { label: t("registration.department"), value: selectedDepartment ? localizedName(selectedDepartment, locale) : "—" },
    { label: t("registration.sectionField"), value: filteredSections.find((item) => String(item.id) === values.sectionId)?.name ?? "—" },
    { label: t("registration.subsection"), value: filteredSubsections.find((item) => String(item.id) === values.subsectionId)?.name ?? "—" },
    { label: t("registration.designation"), value: options.designations.find((item) => String(item.id) === values.designationId)?.name ?? "—" },
    { label: t("registration.manager"), value: options.reportingManagers.find((item) => String(item.id) === values.reportingManagerId)?.name ?? "—" },
  ];
  // The external request form does not collect the HR-only document and
  // additional-information fields, so they stay out of its review summary.
  if (mode !== "public") {
    reviewRows.push(
      { label: "Highest Qualification", value: values.highestQualification || "—" },
      { label: "Total Experience", value: values.totalExperience || "—" },
      { label: "Bank Name", value: values.bankName || "—" },
    );
  }

  if (result) {
    return (
      <div className="mx-auto max-w-xl">
        <div className="card overflow-hidden">
          <div className="bg-emerald-50 px-6 py-8 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100">
              <Check className="h-7 w-7 text-emerald-600" />
            </div>
            <h2 className="mt-4 text-xl font-semibold text-slate-900">{t("register.success")}</h2>
            <p className="mt-1 text-sm text-slate-600">{t("register.successBody")}</p>
          </div>
          <div className="space-y-4 px-6 py-6">
            <div className="rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-center">
              <p className="text-xs font-medium uppercase tracking-wide text-brand-700">{t("register.reference")}</p>
              <p className="mt-1 text-lg font-bold tracking-wide text-brand-900">{result.referenceNo}</p>
            </div>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">{t("common.status")}</dt>
                <dd className="font-medium text-amber-700">Pending HR Verification</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">{t("registration.joiningDate")}</dt>
                <dd className="font-medium text-slate-800">{formatDate(new Date())}</dd>
              </div>
            </dl>
            <div className="rounded-lg bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
              {t("registration.employeeIdNote")}
            </div>
            {mode === "hr" ? (
              <Button className="w-full" onClick={() => router.push("/dashboard/registrations")}>
                {t("nav.pendingRegistrations")}
              </Button>
            ) : (
              <div className="space-y-2">
                <Button className="w-full" onClick={() => window.location.reload()}>
                  {t("register.another")}
                </Button>
                <Link
                  href="/login"
                  className="block w-full rounded-lg border border-slate-300 px-4 py-2.5 text-center text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  {t("register.goToLogin")}
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <ol className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:block lg:space-y-1">
          {steps.map((section, index) => {
            const done = index < step;
            const active = index === step;
            return (
              <li key={section.title}>
                <button
                  type="button"
                  onClick={() => {
                    if (index < step) setStep(index);
                  }}
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition",
                    active ? "bg-brand-50" : index < step ? "hover:bg-slate-50" : "opacity-80",
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                      done && "bg-emerald-100 text-emerald-700",
                      active && "bg-brand-700 text-white",
                      !done && !active && "bg-slate-100 text-slate-500",
                    )}
                  >
                    {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
                  </span>
                  <span className="min-w-0">
                    <span className={cn("block text-sm font-medium leading-snug", active ? "text-brand-800" : "text-slate-700")}>
                      {section.title}
                    </span>
                    <span className="hidden text-xs text-slate-500 lg:block">{section.description}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="mt-4 rounded-lg border border-slate-200 bg-white px-3 py-3 text-xs leading-relaxed text-slate-500">
          <ShieldCheck className="mb-1 h-4 w-4 text-brand-600" />
          {t("registration.mandatoryHint")}
        </div>
      </aside>

      <div className="card p-5 sm:p-6">
        <div className="mb-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-brand-700">
                {currentKey === "review" ? (
                  t("registration.step.review")
                ) : (
                  <>
                    {t("registration.section")} {step + 1} {t("registration.of")} {sectionCount}
                  </>
                )}
              </p>
              <h2 className="mt-1 text-lg font-semibold text-slate-900">{steps[step].title}</h2>
            </div>
            <span className="text-xs text-slate-500">
              {completion}% {t("registration.complete")}
            </span>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${completion}%` }} />
          </div>
        </div>

        {showDraftNotice && currentKey === "personal" ? (
          <div className="mb-5 flex items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <span>{t("registration.draftRestored")}</span>
            <button
              onClick={() => {
                localStorage.removeItem(DRAFT_KEY);
                setValues({});
                setShowDraftNotice(false);
                toast.success(t("action.startOver"));
              }}
              className="inline-flex shrink-0 items-center gap-2 rounded border border-amber-300 bg-white px-2 py-2.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
            >
              <RotateCcw className="h-3.5 w-3.5" /> {t("action.startOver")}
            </button>
          </div>
        ) : null}

        {currentKey === "personal" ? (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Employee ID"
                required
                error={errors.requestedEmployeeCode}
                htmlFor="requestedEmployeeCode"
                className="sm:col-span-2"
                hint="Mandatory unique company employee ID (e.g. BSC0004)"
              >
                <div className="relative">
                  <Input
                    id="requestedEmployeeCode"
                    data-field="requestedEmployeeCode"
                    value={values.requestedEmployeeCode ?? ""}
                    onChange={(event) => {
                      const val = event.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "");
                      set("requestedEmployeeCode", val);
                      checkCodeAvailability(val);
                    }}
                    placeholder="e.g. BSC0004"
                    maxLength={20}
                    className="font-mono font-bold uppercase pr-28"
                  />
                  {idStatus && (
                    <span
                      className={`absolute right-3 top-2.5 text-xs font-semibold ${idStatus.available ? "text-emerald-600" : "text-rose-600"
                        }`}
                    >
                      {idStatus.available ? "✓ Available" : "✗ In use"}
                    </span>
                  )}
                </div>
              </Field>
              <Field label={t("registration.fullName")} required error={errors.fullName} htmlFor="fullName" className="sm:col-span-2">
                <Input id="fullName" data-field="fullName" className="uppercase" value={values.fullName ?? ""} onChange={(event) => set("fullName", event.target.value.toUpperCase())} placeholder={t("registration.fullNamePlaceholder")} />
              </Field>
              <Field label={t("registration.fatherName")} required error={errors.fatherName} htmlFor="fatherName" className="sm:col-span-2">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label={t("registration.guardianRelation")}>
                    {(["FATHER", "HUSBAND"] as const).map((rel) => {
                      const active = (values.guardianRelation ?? "FATHER") === rel;
                      return (
                        <button
                          key={rel}
                          type="button"
                          onClick={() => set("guardianRelation", rel)}
                          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${active ? "bg-white text-brand-700 shadow-xs ring-1 ring-slate-200" : "text-slate-600 hover:text-slate-900"
                            }`}
                        >
                          {rel === "FATHER" ? t("registration.relationFather") : t("registration.relationHusband")}
                        </button>
                      );
                    })}
                  </div>
                  <Input
                    id="fatherName"
                    data-field="fatherName"
                    value={values.fatherName ?? ""}
                    onChange={(event) => set("fatherName", event.target.value)}
                    placeholder={
                      (values.guardianRelation ?? "FATHER") === "HUSBAND"
                        ? t("registration.husbandNamePlaceholder")
                        : t("registration.fatherNamePlaceholder")
                    }
                    className="flex-1"
                  />
                </div>
              </Field>
              <Field label={t("registration.dob")} required error={errors.dateOfBirth} htmlFor="dateOfBirth">
                <Input id="dateOfBirth" type="date" max={new Date().toISOString().slice(0, 10)} value={values.dateOfBirth ?? ""} onChange={(event) => set("dateOfBirth", event.target.value)} />
              </Field>
              <Field label={t("registration.gender")} htmlFor="gender">
                <Select id="gender" value={values.gender ?? ""} onChange={(event) => set("gender", event.target.value)}>
                  <option value="">{t("common.select")}</option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </Select>
              </Field>
              <Field label={t("registration.bloodGroup")} htmlFor="bloodGroup">
                <Select id="bloodGroup" value={values.bloodGroup ?? ""} onChange={(event) => set("bloodGroup", event.target.value)}>
                  <option value="">{t("common.select")}</option>
                  {BLOOD_GROUPS.map((group) => (
                    <option key={group} value={group}>{group}</option>
                  ))}
                </Select>
              </Field>
              <Field label={t("registration.maritalStatus")} htmlFor="maritalStatus">
                <Select id="maritalStatus" value={values.maritalStatus ?? ""} onChange={(event) => set("maritalStatus", event.target.value)}>
                  <option value="">{t("common.select")}</option>
                  <option value="SINGLE">Single</option>
                  <option value="MARRIED">Married</option>
                  <option value="DIVORCED">Divorced</option>
                  <option value="WIDOWED">Widowed</option>
                </Select>
              </Field>
            </div>

            <div data-field="photo">
              <p className="field-label">
                {t("registration.photo")} <span className="text-red-500">*</span>
              </p>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <button type="button" onClick={() => fileInput.current?.click()} aria-label={t("registration.photo")} className="relative flex h-32 w-28 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 hover:border-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-700">
                  {photoPreview ? (
                     
                    <img src={photoPreview} alt={t("registration.photo")} className="h-full w-full object-cover" />
                  ) : (
                    <div className="text-center text-slate-400">
                      <ImagePlus className="mx-auto h-7 w-7" />
                      <p className="mt-1 text-[11px]">{t("registration.photo")}</p>
                    </div>
                  )}
                </button>
                <div className="space-y-2">
                  <input
                    aria-label={t("registration.photo")}
                    ref={fileInput}
                    type="file"
                    accept="image/jpeg,image/jpg,image/png,image/webp"
                    onChange={onPhotoChange}
                    className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-700 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-brand-800"
                  />
                  <p className="text-xs text-slate-500">{t("registration.photoHint")}</p>
                  {photo ? (
                    <Button type="button" variant="outline" size="sm" onClick={removePhoto}>
                      <X className="h-3.5 w-3.5" /> {t("action.remove")}
                    </Button>
                  ) : null}
                  {errors.photo ? (
                    <p className="flex items-center gap-1 text-xs font-medium text-red-600">
                      <CircleAlert className="h-3.5 w-3.5" /> {errors.photo}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {currentKey === "contact" ? (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("registration.mobile")} required error={errors.mobile} htmlFor="mobile">
                <Input id="mobile" data-field="mobile" inputMode="numeric" maxLength={13} value={values.mobile ?? ""} onChange={(event) => set("mobile", event.target.value)} placeholder="10-digit mobile number" />
              </Field>
              <Field label={t("registration.altMobile")} error={errors.altMobile} htmlFor="altMobile">
                <Input id="altMobile" inputMode="numeric" maxLength={13} value={values.altMobile ?? ""} onChange={(event) => set("altMobile", event.target.value)} />
              </Field>
              <Field label={t("registration.email")} error={errors.email} htmlFor="email" className="sm:col-span-2">
                <Input id="email" type="email" value={values.email ?? ""} onChange={(event) => set("email", event.target.value)} />
              </Field>
            </div>
            <div className="border-t border-slate-100 pt-5">
              <h3 className="section-title mb-3">{t("registration.emergencyTitle")}</h3>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label={t("registration.emergencyName")} error={errors.emergencyContactName} htmlFor="emergencyContactName">
                  <Input id="emergencyContactName" value={values.emergencyContactName ?? ""} onChange={(event) => set("emergencyContactName", event.target.value)} />
                </Field>
                <Field label={t("registration.emergencyPhone")} error={errors.emergencyContactPhone} htmlFor="emergencyContactPhone">
                  <Input id="emergencyContactPhone" inputMode="numeric" maxLength={13} value={values.emergencyContactPhone ?? ""} onChange={(event) => set("emergencyContactPhone", event.target.value)} />
                </Field>
                <Field label={t("registration.emergencyRelation")} error={errors.emergencyContactRelation} htmlFor="emergencyContactRelation">
                  <Input id="emergencyContactRelation" value={values.emergencyContactRelation ?? ""} onChange={(event) => set("emergencyContactRelation", event.target.value)} placeholder="Father, spouse, sibling" />
                </Field>
              </div>
            </div>
          </div>
        ) : null}

        {currentKey === "permanent" ? (
          <AddressSection
            prefix={"permanent" satisfies AddressPrefix}
            title={t("address.permanentTitle")}
            hint={t("address.permanentHint")}
            values={values}
            onChange={apply}
            errors={errors}
          />
        ) : null}

        {currentKey === "present" ? (
          <div className="space-y-4">
            <label className="flex items-start gap-3 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-brand-300 text-brand-700"
                checked={values.sameAsPermanent === "true"}
                onChange={(event) => set("sameAsPermanent", event.target.checked ? "true" : "")}
              />
              <span>
                <span className="font-medium">{t("address.sameAsPermanent")}</span>
                <span className="mt-0.5 block text-xs text-brand-800">{t("address.synced")}</span>
              </span>
            </label>

            <AddressSection
              prefix={"present"}
              title={t("address.presentTitle")}
              hint={t("address.presentHint")}
              values={values}
              onChange={apply}
              errors={errors}
              disabled={values.sameAsPermanent === "true"}
              required
            />
          </div>
        ) : null}

        {currentKey === "employment" ? (
          <div className="space-y-5">
            {mode === "hr" ? (
              <div className="rounded-lg border border-brand-100 bg-brand-50 px-4 py-3 text-xs text-brand-800">
                {t("registration.employeeIdHint")}
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("registration.designation")} error={errors.designationId} htmlFor="designationId">
                <ComboSelect
                  id="designationId"
                  value={values.designationId ?? ""}
                  onChange={(value) => set("designationId", value)}
                  options={options.designations.map((item) => ({ value: String(item.id), label: item.name }))}
                  placeholder={t("common.select")}
                  emptyLabel={t("common.select")}
                />
              </Field>
              <Field label={t("registration.manager")} error={errors.reportingManagerId} htmlFor="reportingManagerId">
                <ComboSelect
                  id="reportingManagerId"
                  value={values.reportingManagerId ?? ""}
                  onChange={(value) => set("reportingManagerId", value)}
                  options={options.reportingManagers.map((item) => ({ value: String(item.id), label: item.name }))}
                  placeholder={t("common.select")}
                  emptyLabel={t("common.select")}
                />
              </Field>
              <Field label={t("registration.employmentType")} error={errors.employmentTypeId} htmlFor="employmentTypeId">
                <Select id="employmentTypeId" value={values.employmentTypeId ?? ""} onChange={(event) => set("employmentTypeId", event.target.value)}>
                  <option value="">{t("common.select")}</option>
                  {options.employmentTypes.map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </Select>
              </Field>
              <Field label={t("registration.joiningDate")} error={errors.joiningDate} htmlFor="joiningDate">
                <Input id="joiningDate" type="date" value={values.joiningDate ?? ""} onChange={(event) => set("joiningDate", event.target.value)} />
              </Field>
              <Field label="Employee ID" hint="Unique company employee code (synchronized with Personal Information)" error={errors.requestedEmployeeCode} htmlFor="requestedEmployeeCodeEmp">
                <Input
                  id="requestedEmployeeCodeEmp"
                  value={values.requestedEmployeeCode ?? ""}
                  onChange={(event) => {
                    const val = event.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "");
                    set("requestedEmployeeCode", val);
                    checkCodeAvailability(val);
                  }}
                  placeholder="BSC0004"
                  className="font-mono font-bold uppercase"
                />
              </Field>
            </div>
            <p className="rounded-lg bg-slate-50 px-4 py-3 text-xs text-slate-600">{t("registration.employeeIdNote")}</p>
          </div>
        ) : null}

        {currentKey === "assignment" ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={"Location"} error={errors.locationId} htmlFor="locationId">
                <ComboSelect
                  id="locationId"
                  value={values.locationId ?? ""}
                  onChange={changeStore}
                  options={options.locations.map((item) => ({
                    value: String(item.id),
                    label: localizedName(item, locale),
                    hint: item.code,
                  }))}
                  placeholder={t("common.select")}
                  emptyLabel={t("common.select")}
                />
              </Field>
              <Field label={t("registration.department")} error={errors.departmentId} htmlFor="departmentId">
                <ComboSelect
                  id="departmentId"
                  value={values.departmentId ?? ""}
                  onChange={changeDepartment}
                  options={filteredDepartments.map((item) => ({ value: String(item.id), label: localizedName(item, locale) }))}
                  placeholder={t("common.select")}
                  emptyLabel={t("common.select")}
                />
              </Field>
              <Field label={t("registration.sectionField")} error={errors.sectionId} htmlFor="sectionId" hint={!departmentId ? t("common.select") : undefined}>
                <ComboSelect
                  id="sectionId"
                  value={values.sectionId ?? ""}
                  onChange={changeSection}
                  options={filteredSections.map((item) => ({ value: String(item.id), label: localizedName(item, locale) }))}
                  placeholder={departmentId ? t("common.select") : t("registration.department")}
                  emptyLabel={t("common.select")}
                  disabled={!departmentId}
                />
              </Field>
              <Field label={t("registration.subsection")} error={errors.subsectionId} htmlFor="subsectionId">
                <ComboSelect
                  id="subsectionId"
                  value={values.subsectionId ?? ""}
                  onChange={(value) => set("subsectionId", value)}
                  options={filteredSubsections.map((item) => ({ value: String(item.id), label: localizedName(item, locale) }))}
                  placeholder={sectionId ? t("common.select") : t("registration.sectionField")}
                  emptyLabel={t("common.select")}
                  disabled={!sectionId}
                />
              </Field>
            </div>
            <p className="rounded-lg bg-slate-50 px-4 py-3 text-xs text-slate-600">
              {t("org.subtitle")}
            </p>
          </div>
        ) : null}

        {currentKey === "documents" ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Aadhaar Number" error={errors.aadhaarNumber} htmlFor="aadhaarNumber">
                <Input
                  id="aadhaarNumber"
                  data-field="aadhaarNumber"
                  value={values.aadhaarNumber ?? ""}
                  onChange={(event) => set("aadhaarNumber", event.target.value)}
                  placeholder="12-digit Aadhaar number"
                  maxLength={12}
                />
              </Field>
              <Field label="PAN Number" error={errors.panNumber} htmlFor="panNumber">
                <Input
                  id="panNumber"
                  data-field="panNumber"
                  value={values.panNumber ?? ""}
                  onChange={(event) => set("panNumber", event.target.value.toUpperCase())}
                  placeholder="10-character PAN"
                  maxLength={10}
                />
              </Field>
              <Field label="Bank Name" error={errors.bankName} htmlFor="bankName">
                <Input
                  id="bankName"
                  data-field="bankName"
                  value={values.bankName ?? ""}
                  onChange={(event) => set("bankName", event.target.value)}
                  placeholder="e.g. State Bank of India"
                />
              </Field>
              <Field label="Account Holder Name" error={errors.accountHolderName} htmlFor="accountHolderName">
                <Input
                  id="accountHolderName"
                  data-field="accountHolderName"
                  value={values.accountHolderName ?? ""}
                  onChange={(event) => set("accountHolderName", event.target.value)}
                  placeholder="As per bank passbook"
                />
              </Field>
              <Field label="Bank Account Number" error={errors.accountNumber} htmlFor="accountNumber">
                <Input
                  id="accountNumber"
                  data-field="accountNumber"
                  value={values.accountNumber ?? ""}
                  onChange={(event) => set("accountNumber", event.target.value)}
                  placeholder="Account number"
                />
              </Field>
              <Field label="IFSC Code" error={errors.ifscCode} htmlFor="ifscCode">
                <Input
                  id="ifscCode"
                  data-field="ifscCode"
                  value={values.ifscCode ?? ""}
                  onChange={(event) => set("ifscCode", event.target.value.toUpperCase())}
                  placeholder="11-character IFSC"
                  maxLength={11}
                />
              </Field>
              <Field label="Branch Name" error={errors.branch} htmlFor="branch" className="sm:col-span-2">
                <Input
                  id="branch"
                  data-field="branch"
                  value={values.branch ?? ""}
                  onChange={(event) => set("branch", event.target.value)}
                  placeholder="Branch location"
                />
              </Field>
            </div>
            <p className="rounded-lg bg-slate-50 px-4 py-3 text-xs text-slate-600">
              {t("registration.sensitiveNote")}
            </p>
          </div>
        ) : null}

        {currentKey === "additional" ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Highest qualification" error={errors.highestQualification} htmlFor="highestQualification">
                <Input
                  id="highestQualification"
                  data-field="highestQualification"
                  value={values.highestQualification ?? ""}
                  onChange={(event) => set("highestQualification", event.target.value)}
                  placeholder="e.g. SSLC, PUC, B.Com, MBA"
                />
              </Field>
              <Field label="Total experience" error={errors.totalExperience} htmlFor="totalExperience">
                <Input
                  id="totalExperience"
                  data-field="totalExperience"
                  value={values.totalExperience ?? ""}
                  onChange={(event) => set("totalExperience", event.target.value)}
                  placeholder="e.g. 2 years in retail"
                />
              </Field>
              <Field label="Previous company" error={errors.previousCompany} htmlFor="previousCompany">
                <Input
                  id="previousCompany"
                  data-field="previousCompany"
                  value={values.previousCompany ?? ""}
                  onChange={(event) => set("previousCompany", event.target.value)}
                  placeholder="Previous company name"
                />
              </Field>
              <Field label="Previous work experience" error={errors.previousExperience} htmlFor="previousExperience">
                <Input
                  id="previousExperience"
                  data-field="previousExperience"
                  value={values.previousExperience ?? ""}
                  onChange={(event) => set("previousExperience", event.target.value)}
                  placeholder="Previous experience details"
                />
              </Field>
              <Field label="Education details" error={errors.educationDetails} htmlFor="educationDetails" className="sm:col-span-2">
                <textarea
                  id="educationDetails"
                  data-field="educationDetails"
                  rows={3}
                  value={values.educationDetails ?? ""}
                  onChange={(event) => set("educationDetails", event.target.value)}
                  placeholder="School / college, year of passing, percentage"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </Field>
              <Field label="Skills" error={errors.skills} htmlFor="skills" className="sm:col-span-2">
                <textarea
                  id="skills"
                  data-field="skills"
                  rows={3}
                  value={values.skills ?? ""}
                  onChange={(event) => set("skills", event.target.value)}
                  placeholder="Billing, customer service, tailoring, inventory..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </Field>
            </div>
          </div>
        ) : null}

        {currentKey === "review" ? (
          <div className="space-y-5">
            <p className="rounded-lg border border-brand-100 bg-brand-50 px-4 py-3 text-xs text-brand-800">{t("registration.reviewNote")}</p>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {reviewRows.map((row) => (
                <div key={row.label} className="border-b border-slate-100 pb-2">
                  <dt className="text-xs uppercase tracking-wide text-slate-500">{row.label}</dt>
                  <dd className="mt-0.5 break-words text-sm font-medium text-slate-800">{row.value}</dd>
                </div>
              ))}
            </dl>
            <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
              <input
                type="checkbox"
                data-field="declaration"
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-700"
                checked={values.declaration === "yes"}
                onChange={(event) => set("declaration", event.target.checked ? "yes" : "")}
              />
              <span>{t("registration.declarationText")}</span>
            </label>
            {errors.declaration ? <p className="field-error">{errors.declaration}</p> : null}
          </div>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <Button type="button" variant="outline" onClick={previousStep} disabled={step === 0 || submitting}>
            <ArrowLeft className="h-4 w-4" /> {t("action.previous")}
          </Button>
          <div className="flex items-center gap-2">
            {step < steps.length - 1 ? (
              <Button type="button" onClick={nextStep}>
                {t("action.next")} <ArrowRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button type="button" onClick={submit} loading={submitting} disabled={values.declaration !== "yes" || submitting}>
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />}
                {submitting ? t("registration.submitting") : t("action.submit")}
              </Button>
            )}
          </div>
        </div>
        {step === steps.length - 1 && values.declaration !== "yes" ? (
          <p className="mt-3 text-right text-xs text-slate-500">{t("registration.submitDisabled")}</p>
        ) : null}
      </div>
    </div>
  );
}
