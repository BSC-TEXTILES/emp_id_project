# Access Control: Roles, Teams and Individual Permissions

This document describes how BSC HRMS decides what each user can see and do.

## Concepts

| Term | Meaning |
|---|---|
| **Module** | A part of the system, e.g. *Employee Directory*. Registered in `backend/lib/modules.ts`. |
| **Action** | One of `view`, `create`, `edit`, `delete`, `approve`, `export`, `upload`, `manage`. Each module supports only the actions that make sense for it; the others show "—" in the permission screens. |
| **Grant** | A module action, stored as `module:action` (e.g. `reports:export`). |
| **Server permission key** | The key each API and page checks (e.g. `exports.view`). Every grant expands to one or more keys (see `MODULES` in `modules.ts`). |

## Where access comes from (precedence)

Effective access is computed on **every request** from the database (`getSessionUser` in `backend/lib/auth.ts`), so changes apply immediately, including to sessions that are already open.

1. **Super Admin** has every grant. Individual settings do not apply.
2. **Role** grants are the default (`role_module_access`). Roles are templates and can be edited.
3. **Team** grants are added for members of an active team (`team_module_access`).
4. **Individual GRANT** adds access for one user (`user_module_access`, effect `GRANT`).
5. **Individual DENY** removes a grant for one user, whatever the role or team gives (`effect = DENY`). Nothing lower can bypass it.

The user's access window shows the final result and, for each permission, where it came from (Role / Team / Individual).

When an administrator saves a user's permissions, the client sends the full list the user should end up with. The server stores only the differences from role + team as GRANT/DENY rows. *Reset to role defaults* removes them.

## Location access

A user with a location set (BEL, DAV or SHI) is **location-scoped**: they only see employees, registrations, documents, PF/ESI, bank records, QR codes, dashboards, reports and exports of that location. Leave the location empty for all locations. Super Admin is never scoped.

This is enforced on the server (`backend/lib/scope.ts`). Filters sent by the browser cannot widen it. Records from another location return 403/404.

## Safety rules (enforced by the API)

- An administrator can only grant access they hold themselves. This applies to individual grants, roles they assign, team permissions, and adding users to a team.
- Users cannot change their own permissions, role or status.
- Only a Super Admin can assign the Super Admin role, or edit, reset or deactivate a Super Admin.
- The last active Super Admin cannot be deactivated or moved to another role.
- The Super Admin role cannot be edited. Built-in roles cannot be deleted. A custom role can be deleted only when no user has it.
- Unknown `module:action` values are rejected (422).
- Every change is written to the audit log with the administrator, time and IP:
  `USER_CREATED`, `USER_UPDATED`, `USER_ACCESS_CHANGED`, `PERMISSIONS_CHANGED`, `PERMISSIONS_RESET`, `USER_ACTIVATED`, `USER_DEACTIVATED`, `ROLE_*`, `TEAM_*`.

## Screens

| Screen | Path | Needs |
|---|---|---|
| User Management (Add/Edit with **Module Access & Permissions**) | `/dashboard/users` | User Management: manage |
| User access details and history | `/dashboard/users/{id}` | User Management: manage |
| Roles & Permissions | `/dashboard/roles` | Roles & Permissions: manage |
| Team Management | `/dashboard/teams` | Team Management: view (edit needs manage) |
| Access Overview (matrix, module-wise, team-wise, exceptions, recent changes) | `/dashboard/access` | User Management: manage |

The sidebar and dashboard widgets only show what the user can access. Every page and API also checks again on the server.

## APIs

| Method | Path | Purpose |
|---|---|---|
| GET/POST | `/api/users` | List / create (accepts `teamId`, `departmentId`, `reportingManagerId`, optional `grants`/`denies`) |
| PATCH/DELETE/POST | `/api/users/{id}` | Update / deactivate / reactivate |
| GET/PUT | `/api/users/{id}/access` | Effective access, sources, history / save `{ grants }` or `{ reset: true }` |
| GET/POST | `/api/roles` | List / create (`copyFromId` duplicates a role) |
| PATCH/DELETE | `/api/roles/{id}` | Edit name, description, `grants` / delete custom role |
| GET/POST | `/api/teams` | List / create |
| PATCH/DELETE | `/api/teams/{id}` | Edit details, `grants`, `memberIds` (adding a member from another team transfers them) / delete |

## Adding a new module

1. Add an entry to `MODULES` in `backend/lib/modules.ts` with its actions and the server permission keys they grant.
2. Protect its pages with `requirePageUser("<key>")` and its APIs with `requireApiUser("<key>")`.
3. Add a sidebar entry in `frontend/src/components/layout/shell.tsx` with the same key.

The module then appears automatically in every permission screen and the Access Overview. Super Admin receives it immediately. Other roles get it when an administrator enables it.

## Database

Migration `20261202000000_rbac_teams_module_access` adds `teams`, `role_module_access`, `team_module_access`, `user_module_access`, `roles.isSystem` and `users.teamId/departmentId/reportingManagerId`. All changes are additive.

On first run, roles that have no module access are converted from their previous permissions, so nobody loses access. The seed does this, and so does the start-up safety net in `backend/lib/db.ts` if the seed did not run. The seed never overwrites a role an administrator has already configured.

## Tests

- `backend/tests/modules.test.ts`: registry and precedence rules (unit).
- `backend/tests/rbac.integration.test.ts`: end-to-end against a running app. It covers creating a user with a role and team, saving individual permissions, blocked URLs and APIs, location scope, team inheritance, individual restriction over a team grant, immediate revocation, audit entries, escalation and Super Admin protection, and role create/duplicate/edit/delete.

Run with the app started (`npm run dev`): `npx vitest run`.

## Deletion management

All permanent deletions go through `backend/lib/deletion.ts`.

| Record | API | Permission (module action) |
|---|---|---|
| Employee (complete) | `DELETE /api/employees/{id}` body `{ "confirmEmployeeCode": "<Employee ID>" }` | `employees.delete` (Employee Profile: Delete) |
| Registration | `DELETE /api/registrations/{id}` | `registrations.delete` (Pending Registrations: Delete) |
| Employee document | `DELETE /api/documents/{id}` | `documents.delete` (Employee Documents: Delete) |
| Department / section / subsection / floor | `DELETE /api/org/{entity}?id=` | `masters.delete` (Departments & Sections: Delete) |
| Designation, location and other masters | `DELETE /api/masters/{type}?id=` | `masters.delete` |

Defaults: Super Admin, HR Admin and HR Executive hold every delete action (migration `20261203000000_deletion_management` and the seed). Other roles get none unless an administrator grants it.

Every delete:
- checks the permission on the server; a refusal returns 403 and is audited as `DELETE_DENIED`;
- is rate-limited (20 per user per minute) and locked per record, so a duplicate request gets 409;
- runs the database work in one transaction; if it fails, nothing changes and a `FAILED` audit row with a reference ID is written;
- removes files only after the commit, only inside the storage root, and only when no remaining row still uses them. A file that cannot be removed marks the audit row `PARTIAL`; paths are never returned to the browser;
- writes an audit row with the record type, record ID, Employee ID, user, role, time, IP, result and reference ID. Audit rows cannot be edited or deleted through the application.

**Complete employee deletion** removes the employee, photographs, documents (and verification history), QR tokens, bank details, leave, birthday, assignment and activity rows, and the employee's registration(s) and their uploads. User accounts, job applications and assets that pointed at the employee are unlinked, not deleted.

**Retention:** if the employee has loans, payslips or PF/ESI records, they are *anonymised* instead: personal data, photos, documents, QR codes, bank details and registration data are removed; the employee ID, name, joining date, UAN/PF/ESIC numbers and the financial/statutory rows are kept, and the status becomes Inactive.

**Masters** that are still used by employees, registrations or users cannot be deleted (409). Deactivate them instead.
