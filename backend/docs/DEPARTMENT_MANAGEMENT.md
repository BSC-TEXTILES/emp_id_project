# Department Management — Workflow

Module: **Departments & Sections** (`/dashboard/departments`), permission `masters.manage`.

## Hierarchy

```
Store (location) → Floor → Department → Section → Subsection → Employee
```

- A department may be global or restricted to a store and/or floor.
- A floor always belongs to one store; assigning a floor from another store is rejected.
- Sections belong to a department; subsections belong to a section.
- Deleting a parent requires all children to be removed or reassigned first.
- Organisation assignment never grants system access — permissions come only from roles.

## Managing the catalogue

### Add a department
1. Click **Add department**.
2. Enter the English name (required), Kannada name (optional but recommended), optional code and sort order.
3. Optionally restrict it to a store/floor.
4. Save. It appears immediately in registration and employee-edit dropdowns.

### Add sections and subsections
1. Select the department in the left list.
2. Click **Add section**, enter the name/Kannada name, save.
3. Inside the section row click **Add subsection**.

Names must be unique within their parent; duplicates return an error and change nothing.

### Rename / reorder
Use the pencil button. Renaming does not change IDs, employee links or stored history labels.

### Activate / deactivate
Use the activate/deactivate action. Inactive records disappear from new registration/transfer dropdowns but remain visible here (with an “Inactive” badge) and continue to be shown on existing employee profiles.

### Delete safely
Delete is allowed only when nothing references the record. Otherwise the API returns HTTP 409 and explains that the record is in use; deactivate it instead. This protects referential integrity and historical records.

### Floors
The **Floor** card lists floors per store. Add, rename, deactivate or delete them (delete is refused while employees, registrations or departments reference the floor).

## Transferring an employee

1. Click **Transfer employee** on the right-hand card.
2. Search by name or employee ID (minimum 2 characters).
3. Choose the new store/floor/department/section/subsection. Changing a parent clears invalid children automatically.
4. Enter an optional reason and confirm.

Result:

- employee assignment fields update atomically;
- `employee_department_assignments` snapshot is updated;
- a `department_assignment_history` row records the previous and new path, the actor and the reason;
- an employee activity entry, an audit log entry and HR notifications are written.

History is displayed under the employee profile → **Employment** tab and is available at `GET /api/employees/:id/transfer`.

## Employee counts

Every department, section, subsection and floor shows the live employee count computed from MySQL. Departments also show their section count. Counts are not cached separately, so they always reflect the current records.

## Search and filter

Use the search box to filter departments by department, section or subsection name. The store filter limits the list to departments assigned to that store plus global departments.

## Initial catalogue

`npm run db:seed` (or `npm run db:catalog`) loads the textile catalogue: 23 unique departments, 49 sections and 96 subsections with English and Kannada names, covering Sarees, Men’s/Women’s/Kids’ wear, cosmetics, accessories, footwear, home furnishing, fabrics, innerwear, billing, inventory, visual merchandising, HR, payroll, accounts, customer service, security, housekeeping, administration, IT, marketing and e-commerce.

The seed is idempotent:

- existing departments are matched by name and keep their IDs;
- existing sections/subsections are matched within their parent;
- nothing is duplicated and no employee assignment is changed.

## Audit

Every create, update, rename, activation change, deletion and transfer writes an `audit_logs` entry with the actor, entity, id and details. Transfers also appear in the employee’s activity timeline.
