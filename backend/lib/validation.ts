import { z } from "zod";

const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

export const optionalText = (max: number) =>
  z.preprocess(emptyToUndefined, z.string().trim().max(max, `Must be ${max} characters or fewer`).optional());

export const requiredText = (label: string, max: number, min = 2) =>
  z
    .string()
    .trim()
    .min(min, `${label} is required`)
    .max(max, `${label} is too long`);

export const mobileField = z
  .string()
  .trim()
  .regex(/^(\+91[-\s]?)?[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number");

export const optionalMobile = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .trim()
    .regex(/^(\+91[-\s]?)?[6-9]\d{9}$/, "Enter a valid 10-digit mobile number")
    .optional(),
);

export const optionalEmail = z.preprocess(
  emptyToUndefined,
  z.string().trim().email("Enter a valid email address").max(160).optional(),
);

const optionalDate = z.preprocess(emptyToUndefined, z.coerce.date().optional());

export const birthDateField = z.preprocess(
  emptyToUndefined,
  z.coerce
    .date({
      message: "Enter a valid date of birth",
    })
    .refine((d) => d <= new Date(), "Date of birth cannot be in the future")
    .refine((d) => d >= new Date("1920-01-01"), "Enter a valid date of birth")
);

const optionalAddressText = (max: number) =>
  z.preprocess(emptyToUndefined, z.string().trim().max(max, `Must be ${max} characters or fewer`).optional());

const optionalLatitude = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : Number(v)),
  z.number().min(-90, "Latitude must be between -90 and 90").max(90).optional(),
);

const optionalLongitude = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : Number(v)),
  z.number().min(-180, "Longitude must be between -180 and 180").max(180).optional(),
);

const booleanField = z.preprocess(
  (v) => v === true || v === "true" || v === "on" || v === "1",
  z.boolean(),
).default(false);

const optionalInt = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : Number(v)),
  z.number().int().positive().optional(),
);

const genderField = z.preprocess(emptyToUndefined, z.enum(["MALE", "FEMALE", "OTHER"]).optional());
const maritalField = z.preprocess(
  emptyToUndefined,
  z.enum(["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"]).optional(),
);

const guardianRelationField = z.preprocess(
  (v) => (typeof v === "string" && v.trim() ? v.trim().toUpperCase() : "FATHER"),
  z.enum(["FATHER", "HUSBAND"]).default("FATHER"),
);

export const registrationSchema = z.object({
  fullName: requiredText("Employee full name", 120).transform((v) => v.toUpperCase()),
  guardianRelation: guardianRelationField,
  fatherName: requiredText("Father / Husband name", 120),
  dateOfBirth: birthDateField,
  gender: genderField,
  mobile: mobileField,
  altMobile: optionalMobile,
  email: optionalEmail,
  bloodGroup: optionalText(10),
  maritalStatus: maritalField,
  currentAddress: requiredText("Current address", 500, 5),
  permanentAddress: optionalText(500),
  state: optionalText(80),
  district: optionalText(80),
  pincode: z.preprocess(
    emptyToUndefined,
    z.string().trim().regex(/^\d{6}$/, "PIN code must be 6 digits").optional(),
  ),

  presentHouse: optionalAddressText(100),
  presentStreet: optionalAddressText(180),
  presentArea: optionalAddressText(180),
  presentVillage: optionalAddressText(140),
  presentCity: optionalAddressText(140),
  presentDistrict: optionalAddressText(140),
  presentState: optionalAddressText(140),
  presentPincode: z.preprocess(
    emptyToUndefined,
    z.string().trim().regex(/^\d{4,10}$/, "PIN code must be 4-10 digits").optional(),
  ),
  presentCountry: optionalAddressText(80),
  presentLatitude: optionalLatitude,
  presentLongitude: optionalLongitude,
  presentPlaceId: optionalAddressText(255),
  sameAsPermanent: booleanField,

  permanentHouse: optionalAddressText(100),
  permanentStreet: optionalAddressText(180),
  permanentArea: optionalAddressText(180),
  permanentVillage: optionalAddressText(140),
  permanentCity: optionalAddressText(140),
  permanentDistrict: optionalAddressText(140),
  permanentState: optionalAddressText(140),
  permanentPincode: z.preprocess(
    emptyToUndefined,
    z.string().trim().regex(/^\d{4,10}$/, "PIN code must be 4-10 digits").optional(),
  ),
  permanentCountry: optionalAddressText(80),
  permanentLatitude: optionalLatitude,
  permanentLongitude: optionalLongitude,
  permanentPlaceId: optionalAddressText(255),

  departmentId: optionalInt,
  sectionId: optionalInt,
  subsectionId: optionalInt,
  floorId: optionalInt,
  designationId: optionalInt,
  locationId: optionalInt,
  employmentTypeId: optionalInt,
  reportingManagerId: optionalInt,
  joiningDate: optionalDate,
  assignedFloor: optionalText(60),
  requestedEmployeeCode: z
    .preprocess(
      (v) => (typeof v === "string" && v.trim() ? v.trim().toUpperCase() : undefined),
      z.string().regex(/^[A-Z0-9][A-Z0-9-]{1,29}$/, "Employee ID may only contain uppercase letters, numbers and hyphens").optional()
    ),

  highestQualification: optionalText(120),
  educationDetails: optionalText(2000),
  previousCompany: optionalText(160),
  previousExperience: optionalText(80),
  totalExperience: optionalText(80),
  skills: optionalText(1000),
  certifications: optionalText(2000),
  otherInformation: optionalText(2000),
  emergencyContactName: optionalText(120),
  emergencyContactPhone: optionalMobile,
  emergencyContactRelation: optionalText(60),

  bankName: optionalText(120),
  accountHolderName: optionalText(120),
  accountNumber: optionalText(40),
  ifscCode: z.preprocess(
    emptyToUndefined,
    z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Enter a valid IFSC code").optional(),
  ),
  branch: optionalText(120),
  aadhaarNumber: z.preprocess(
    emptyToUndefined,
    z.string().trim().regex(/^\d{12}$/, "Aadhaar number must be 12 digits").optional(),
  ),
  panNumber: z.preprocess(
    emptyToUndefined,
    z.string().trim().toUpperCase().regex(/^[A-Z]{5}\d{4}[A-Z]$/, "Enter a valid PAN number").optional(),
  ),
});

export type RegistrationInput = z.infer<typeof registrationSchema>;

export const reviewRegistrationSchema = z.object({
  action: z.enum(["APPROVE", "REJECT", "CORRECTION"]),
  remarks: optionalText(2000),
  employeeCode: optionalText(30),
  locationId: optionalInt,
  departmentId: optionalInt,
  designationId: optionalInt,
  sectionId: optionalInt,
  subsectionId: optionalInt,
  floorId: optionalInt,
});

export const employeeUpdateSchema = registrationSchema.partial().extend({
  fullName: requiredText("Employee full name", 120).transform((v) => v.toUpperCase()),
  fatherName: requiredText("Father / Husband name", 120),
  mobile: mobileField,
  currentAddress: requiredText("Current address", 500, 5),
  statusCode: optionalText(30),
  employeeCode: z
    .preprocess(
      (v) => (typeof v === "string" && v.trim() ? v.trim().toUpperCase() : undefined),
      z.string().regex(/^[A-Z0-9][A-Z0-9-]{1,29}$/, "Employee ID may only contain uppercase letters, numbers and hyphens").optional()
    ),
});

export const changeStatusSchema = z.object({
  statusCode: z.string().trim().min(1, "Select a status"),
  remarks: optionalText(500),
});

export const loginSchema = z.object({
  email: z.string().trim().min(1, "Email, mobile number, or Employee ID is required"),
  password: z.string().min(1, "Password is required").max(200),
});

export const userCreateSchema = z.object({
  name: requiredText("Name", 120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z
    .string()
    .min(10, "Password must be at least 10 characters")
    .regex(/[A-Z]/, "Include an uppercase letter")
    .regex(/[a-z]/, "Include a lowercase letter")
    .regex(/\d/, "Include a number"),
  phone: optionalMobile,
  roleId: z.coerce.number().int().positive({ message: "Select a role" }),
  locationId: optionalInt,
  status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]).default("ACTIVE"),
});

export const userUpdateSchema = userCreateSchema.omit({ password: true }).partial().extend({
  name: requiredText("Name", 120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  roleId: z.coerce.number().int().positive(),
});

export const passwordResetSchema = z.object({
  password: z
    .string()
    .min(10, "Password must be at least 10 characters")
    .regex(/[A-Z]/, "Include an uppercase letter")
    .regex(/[a-z]/, "Include a lowercase letter")
    .regex(/\d/, "Include a number"),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: z
      .string()
      .min(10, "Password must be at least 10 characters")
      .regex(/[A-Z]/, "Include an uppercase letter")
      .regex(/[a-z]/, "Include a lowercase letter")
      .regex(/\d/, "Include a number"),
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const masterItemSchema = z.object({
  name: requiredText("Name", 120),
  code: optionalText(30),
  isActive: z.preprocess((v) => v === true || v === "true" || v === "on", z.boolean()).default(true),
  departmentId: optionalInt,
  mobile: optionalMobile,
  sortOrder: z.preprocess(
    (v) => (v === "" || v === undefined || v === null ? 0 : Number(v)),
    z.number().int().min(0).max(999),
  ),
  address: optionalText(255),
});

export const documentMetaSchema = z.object({
  title: requiredText("Document title", 160),
  description: optionalText(1000),
  categoryId: z.coerce.number().int().positive("Select a document category"),
});

export const documentReviewSchema = z.object({
  verificationStatus: z.enum(["PENDING", "VERIFIED", "REJECTED"]),
  hrRemarks: optionalText(1000),
});

export const settingsSchema = z.object({
  company_name: optionalText(120),
  company_tagline: optionalText(160),
  company_address: optionalText(255),
  company_phone: optionalText(30),
  company_email: optionalEmail,
  employee_id_prefix: optionalText(10),
  employee_id_padding: optionalText(2),
  employee_id_default_location: optionalText(10),
  employee_id_location_map: optionalText(4000),
  loan_categories: optionalText(4000),
  loan_document_categories: optionalText(4000),
  public_registration_locked: optionalText(10),
  public_registration_lock_message: optionalText(300),
  public_registration_deadline: optionalText(40),
});
