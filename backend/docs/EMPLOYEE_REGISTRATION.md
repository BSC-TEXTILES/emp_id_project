# Employee Registration — User Guide

## For employees (public, no login)

Open `/register` from the HR login page (“New Employee? Register Here”) or from the link HR shares.

The form has nine sections. You can move back to any completed section; a draft of your text answers is saved in your browser (the photograph is never saved and must be selected again).

### 1. Personal Information
Full name, father’s name, mother’s name, date of birth, gender, blood group, marital status and a passport-style photograph (JPG/PNG/WEBP, max 15 MB).

### 2. Contact Information
Mobile number (required), alternate number, email and an emergency contact (name, number, relationship).

### 3. Permanent Address
Start typing in **Search address**. Choose a suggestion to fill house/building, street, area, village/town, city, district, state, PIN code, country, latitude, longitude and Google Place ID. You can also type every field manually. Use the expandable section to check the coordinates and Place ID.

### 4. Present Address
Tick **Same as permanent address** to copy and lock the present address. It stays synchronised if you change the permanent address. Untick it to edit the present address independently. Present city, state and a 6-digit PIN code are required.

### 5. Employment Information
Designation/role, reporting manager, employment type and joining date. HR decides the final employee ID.

### 6. Department & Section Assignment
Choose **Store/branch → Floor → Department → Section → Subsection**. Floors are limited to the chosen store; sections are limited to the chosen department; subsections are limited to the chosen section. Leaving a subsection empty is allowed for departments that do not need one.

### 7. Documents & Verification
Aadhaar number, PAN, bank name, account holder, account number, IFSC and branch. These values are encrypted before storage and are visible only to authorised HR staff. Tick the declaration in the final step. Physical/PDF documents are uploaded with HR after approval.

### 8. Additional Information
Highest qualification, total experience, previous company/experience, education details and skills.

### 9. Review & Submit
Check the summary, tick the declaration and submit. You will receive a **registration reference number** (for example `REG-20261130-AB12CD`). Status: *Pending HR Verification*.

You do not need a username or password. HR will contact you if a correction is required.

## For HR staff

1. Sign in and open **Employee Registration** (`/dashboard/registrations/new`) to register someone on their behalf, or **Pending Registrations** to review submissions.
2. Open a registration to see personal, address, employment, education and masked bank details.
3. Choose:
   - **Approve** — creates the employee, employee ID (auto or supplied), assignment snapshot and QR identity token in one transaction;
   - **Request correction** — returns the registration with remarks;
   - **Reject** — closes the registration with remarks.
4. On approval the employee appears in the directory and QR cards module and receives a revocable QR identity token.

### Validation rules enforced by the server

- Mobile must be a valid Indian mobile number; duplicates against employees or open registrations are rejected.
- Sections must belong to the selected department; subsections must belong to the selected section; floors must belong to the selected store.
- Inactive departments/sections/subsections/floors are rejected for new assignments.
- Aadhaar (12 digits), PAN (`ABCDE1234F`), IFSC and account number formats are validated.
- Photograph is mandatory and its MIME type is verified by file signature.

### Editing an employee

Open the employee profile → **Edit details**. The same twin-address and dependent-dropdown behaviour applies. Sensitive bank/ID fields are only replaced when a new value is entered. Organisation changes are written to the assignment history with the acting user.

### Notes

- Present and permanent addresses are stored separately; the legacy single-line address used by reports is generated automatically.
- If Google address lookup is unavailable, all address fields can be entered manually.
- Language can be switched to Kannada at the top of the page; the choice is remembered.
