import type { DocumentRow } from "@/components/employees/documents-panel";

/** Row shapes for results returned by the untyped MySQL client. */
export type ModuleAccessRow = { effect?: string; grant: string };

export type EmployeeDocumentDbRow = Omit<DocumentRow, "uploadedAt" | "category"> & {
  uploadedAt: Date;
  categoryId: number;
  category: { id: number; name: string } | null;
};

export type AssignmentHistoryRow = {
  id: number;
  fromPath: string | null;
  toPath: string | null;
  effectiveAt: Date;
  reason: string | null;
  changedBy: { name: string } | null;
};

export type ActivityLogRow = {
  id: number;
  action: string;
  details: string | null;
  createdAt: Date;
  actor: { name: string } | null;
};
