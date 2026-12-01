# Database Schema

MySQL 8, `utf8mb4` / `utf8mb4_unicode_ci`. The schema is defined by the numbered SQL files in `backend/database/migrations/`, which are the deployment source of truth and are applied with `npm run db:migrate`.

## Migrations

| Migration | Summary |
| --- | --- |
| `001_baseline.sql` | Initial schema (roles, users, sessions, employees, registrations, documents, QR, audits, masters, settings) |
| `002_loans.sql` | Loans, installments, loan audit events and loan documents |
| `003_birthday_management.sql` | Birthday notifications and wishes |
| `004_registration_documents_additional_info.sql` | Registration documents and additional registration/profile fields |
| `005_rbac_teams_module_access.sql` | Teams and role/team/user module access |
| `006_deletion_management.sql` | Deletion audit fields and delete grants |
| `007_user_data_scope.sql` | Per-user record-level data scopes |
| `008_profile_sections_download_print.sql` | Section-level profile access and download/print grants |
| `009_refresh_tokens.sql` | Persistent refresh-token rotation |

The enhancement migrations are additive: `ADD COLUMN`, `CREATE TABLE`, `CREATE INDEX` and foreign keys. No existing column is dropped or rewritten, and no existing row is modified.

## Tables (30 application tables)

### Access control

| Table | Key columns / constraints |
| --- | --- |
| `roles` | `code` unique, `name`, `description` |
| `permissions` | `key` unique, `label` |
| `role_permissions` | PK `(roleId, permissionId)`, cascades |
| `users` | `email` unique, `passwordHash`, `roleId`, `locationId`, **`language` (varchar 8, default `en`)**, status, login timestamps |
| `sessions` | `tokenHash` unique (SHA-256), `expiresAt`, `lastSeenAt`; cascade on user |
| `login_activities` | email, success, IP, user agent |

### Master data

| Table | Key columns / constraints |
| --- | --- |
| `locations` (stores) | `code` unique, `name`, `nameKn`, `isStore`, `isActive` |
| `floors` | `(locationId, name)` unique, FK → locations (cascade), active, sort order |
| `departments` | `name` unique, `code` unique, `nameKn`, optional `storeId` → locations, optional `floorId` → floors, active, sort order |
| `employee_sections` | `(name, departmentId)` unique, `nameKn`, FK → departments (set null), active, sort order |
| `subsections` | `(name, sectionId)` unique, `nameKn`, FK → employee_sections (cascade), active, sort order |
| `designations` | `name` unique |
| `employment_types` | `name` unique |
| `reporting_managers` | `name`, optional mobile |
| `employee_statuses` | `code` PK |
| `registration_statuses` | `code` PK |
| `document_categories` | `name` unique, sort order |

Indexes added on `departments(storeId)`, `departments(floorId)`, `subsections(sectionId)`, `floors(locationId)`.

### Employees and registrations

Both tables share:

- personal/contact fields, encrypted sensitive columns (`aadhaarEnc`/`aadhaarNumber`, `panEnc`/`panNumber`, `accountNumberEnc`/`accountNumber`),
- legacy address columns (`currentAddress`, `permanentAddress`, `state`, `district`, `pincode`),
- **structured present address**: `presentHouse`, `presentStreet`, `presentArea`, `presentVillage`, `presentCity`, `presentDistrict`, `presentState`, `presentPincode`, `presentCountry`, `presentLatitude` (double), `presentLongitude`, `presentPlaceId`, `sameAsPermanent` (boolean),
- **structured permanent address**: same fields with the `permanent` prefix,
- organisation: `locationId`, `floorId`, `departmentId`, `sectionId`, **`subsectionId`**, `designationId`, `employmentTypeId`, `reportingManagerId`.

`employees.employeeCode` is unique. `employee_registrations.referenceNo` is unique. `employees.registrationId` is a legacy unique column and is currently unused (always null).

Indexes include `employees(statusCode, departmentId, locationId, sectionId, subsectionId, fullName, mobile, joiningDate)` and registration indexes on status/mobile/date/location.

### Organisation assignment

| Table | Columns |
| --- | --- |
| `employee_department_assignments` | `employeeId` **unique**, `storeId`, `floorId`, `departmentId`, `sectionId`, `subsectionId`, `designationId`, `reportingManagerId`, `effectiveFrom`, timestamps; FK employee (cascade), department (set null) |
| `department_assignment_history` | `employeeId`, `fromDepartmentId`, `toDepartmentId`, `fromPath`, `toPath`, `reason`, `changedById`, `effectiveAt`; FKs employee (cascade), departments (set null), user (set null); index `(employeeId, effectiveAt)` |

### Documents, QR, activity

| Table | Notes |
| --- | --- |
| `employee_photos` | primary photo, uploader |
| `employee_documents` | version group + version unique, current flag, verification status, uploader/verifier |
| `employee_qr_tokens` | unique random `token`, active flag, revoked timestamp |
| `employee_activity_logs` | employee timeline, actor |
| `notifications` | per-user inbox |
| `audit_logs` | actor, action, entity, entityId, details, IP |
| `system_settings` | key/value |
| `id_sequences` | row-locked employee ID sequence |

### Internationalisation

| Table | Columns |
| --- | --- |
| `translations` | `id`, `locale` (varchar 8), `key` (varchar 160), `value` (text), `source` (`manual`/`google`), `reviewed` boolean, `updatedById`, timestamps; **unique `(locale, key)`**, index on `locale` |

The seed inserts all reviewed Kannada entries (`source = manual`, `reviewed = true`). Generated entries are stored unreviewed and can be edited/approved through `/api/translations`.

## Data integrity and deletion

- Deleting a department is refused while employees, registrations, sections, assignment snapshots or history rows reference it.
- Deleting a section is refused while employees, registrations or subsections exist.
- Deleting a subsection/floor is refused while employees or registrations reference it.
- Employees cascade-delete photos, documents, QR tokens, activity and assignment history (explicit HR delete only).
- Renaming a department/section does not rewrite stored history labels.

## Backup and restore

See README section 8 (`scripts/backup.sh`, `scripts/restore.sh`). The dump includes translations and assignment history.
