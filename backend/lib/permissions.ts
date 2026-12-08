export const PERMISSIONS = {
  DASHBOARD_VIEW: "dashboard.view",
  EMPLOYEES_VIEW: "employees.view",
  EMPLOYEES_CREATE: "employees.create",
  EMPLOYEES_EDIT: "employees.edit",
  EMPLOYEES_STATUS: "employees.status",
  EMPLOYEES_DELETE: "employees.delete",
  REGISTRATIONS_DELETE: "registrations.delete",
  MASTERS_DELETE: "masters.delete",
  REGISTRATIONS_VIEW: "registrations.view",
  REGISTRATIONS_CREATE: "registrations.create",
  REGISTRATIONS_REVIEW: "registrations.review",
  DOCUMENTS_VIEW: "documents.view",
  DOCUMENTS_UPLOAD: "documents.upload",
  DOCUMENTS_VERIFY: "documents.verify",
  DOCUMENTS_DELETE: "documents.delete",
  QR_VIEW: "qr.view",
  QR_MANAGE: "qr.manage",
  SCAN_USE: "scan.use",
  EXPORTS_VIEW: "exports.view",
  MASTERS_MANAGE: "masters.manage",
  USERS_MANAGE: "users.manage",
  AUDIT_VIEW: "audit.view",
  SETTINGS_MANAGE: "settings.manage",
  NOTIFICATIONS_VIEW: "notifications.view",
  SALARY_DOCS_VIEW: "salary_docs.view",
  SALARY_DOCS_CREATE: "salary_docs.create",
  SALARY_DOCS_EDIT: "salary_docs.edit",
  SALARY_DOCS_SYNC: "salary_docs.sync",
  SALARY_DOCS_EXPORT: "salary_docs.export",
  ERROR_TRACKING_VIEW: "error_tracking.view",
  ERROR_TRACKING_MANAGE: "error_tracking.manage",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ROLE_CODES = {
  SUPER_ADMIN: "SUPER_ADMIN",
  HR_ADMIN: "HR_ADMIN",
  HR_EXECUTIVE: "HR_EXECUTIVE",
  LOCATION_MANAGER: "LOCATION_MANAGER",
} as const;

export type RoleCode = (typeof ROLE_CODES)[keyof typeof ROLE_CODES];

/** Permission sets shown in UI; the server always re-checks against the database. */
export function hasPermission(permissions: string[], key: string): boolean {
  return permissions.includes(key);
}

export function isLocationScoped(roleCode: string): boolean {
  return roleCode === ROLE_CODES.LOCATION_MANAGER;
}
