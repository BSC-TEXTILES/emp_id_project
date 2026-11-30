// Documents an applicant can upload in "Documents & Verification" (registration
// section 7). Each slot maps to a document category; on approval the files are
// attached to the new employee as PENDING documents for HR verification.
export const REGISTRATION_DOCUMENT_SLOTS = [
  { field: "doc_aadhaar", code: "PERSONAL_AADHAAR", group: "PERSONAL", title: "Aadhaar Card" },
  { field: "doc_pan", code: "PERSONAL_PAN", group: "PERSONAL", title: "PAN Card" },
  { field: "doc_bank", code: "BANK_PASSBOOK", group: "BANK", title: "Bank Passbook" },
  { field: "doc_address", code: "PERSONAL_ADDRESS_PROOF", group: "PERSONAL", title: "Address Proof" },
  { field: "doc_education", code: "EDU_OTHER", group: "EDUCATION", title: "Education Certificate" },
  { field: "doc_other", code: "PERSONAL_OTHER", group: "PERSONAL", title: "Other Supporting Document" },
] as const;

export type RegistrationDocumentSlot = (typeof REGISTRATION_DOCUMENT_SLOTS)[number];
