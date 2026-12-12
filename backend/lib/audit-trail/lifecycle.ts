/**
 * Builds the employee workflow diagram from recorded events. Pure (no database),
 * so it is shared by the API and unit tests. Steps with no event fall back to
 * facts stored on the records themselves (e.g. a registration approved before
 * tracking existed), which are flagged as `source: "record"`, never invented.
 */
import { LIFECYCLE_STEPS, type LifecycleStepKey, type StepStatus } from "./catalog";

export type LifecycleEvent = {
  id: number;
  eventType: string;
  step: LifecycleStepKey | null;
  stepStatus: StepStatus | null;
  occurredAt: Date;
  actorName: string | null;
  actorRole: string | null;
  description: string;
  remarks: string | null;
  result: string;
  transactionId: string;
};

export type LifecycleFacts = {
  registration?: {
    id: number;
    referenceNo: string;
    statusCode: string;
    createdAt: Date;
    reviewedAt: Date | null;
    reviewedByName: string | null;
    hrRemarks: string | null;
  } | null;
  employee?: {
    id: number;
    employeeCode: string;
    createdAt: Date;
    createdByName: string | null;
  } | null;
  qr?: { createdAt: Date; isActive: boolean } | null;
};

export type NodeStatus = StepStatus | "PENDING";

export type LifecycleNode = {
  key: LifecycleStepKey;
  label: string;
  stage: string;
  branch: boolean;
  status: NodeStatus;
  current: boolean;
  source: "audit" | "record" | null;
  at: string | null;
  by: string | null;
  byRole: string | null;
  remarks: string | null;
  description: string | null;
  transactionId: string | null;
  eventCount: number;
  events: { id: number; eventType: string; at: string; by: string | null; status: string | null; description: string }[];
};

export type LifecycleDiagram = {
  nodes: LifecycleNode[];
  currentStep: LifecycleStepKey | null;
  overallStatus: "IN_PROGRESS" | "ACTION_REQUIRED" | "REJECTED" | "COMPLETED";
};

const MAIN_FLOW: LifecycleStepKey[] = [
  "REGISTRATION_INITIATED",
  "DETAILS_SUBMITTED",
  "HR_VERIFICATION",
  "HR_APPROVAL",
  "MANAGEMENT_APPROVAL",
  "ID_CARD_GENERATION",
  "QR_CODE_GENERATION",
  "ID_CARD_PREVIEW",
  "ID_CARD_DOWNLOAD_PRINT",
  "ID_CARD_ISSUED",
  "COMPLETED",
];

export function buildLifecycle(events: LifecycleEvent[], facts: LifecycleFacts = {}): LifecycleDiagram {
  const sorted = [...events].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.id - b.id);
  const byStep = new Map<LifecycleStepKey, LifecycleEvent[]>();
  for (const e of sorted) {
    if (!e.step) continue;
    const list = byStep.get(e.step) ?? [];
    list.push(e);
    byStep.set(e.step, list);
  }

  const nodes = new Map<LifecycleStepKey, LifecycleNode>();
  for (const def of LIFECYCLE_STEPS) {
    const list = byStep.get(def.key) ?? [];
    const last = list[list.length - 1];
    nodes.set(def.key, {
      key: def.key,
      label: def.label,
      stage: def.stage,
      branch: "branch" in def ? Boolean(def.branch) : false,
      status: last?.stepStatus ?? "PENDING",
      current: false,
      source: last ? "audit" : null,
      at: last ? last.occurredAt.toISOString() : null,
      by: last?.actorName ?? null,
      byRole: last?.actorRole ?? null,
      remarks: last?.remarks ?? null,
      description: last?.description ?? null,
      transactionId: last?.transactionId ?? null,
      eventCount: list.length,
      events: list.map((e) => ({
        id: e.id,
        eventType: e.eventType,
        at: e.occurredAt.toISOString(),
        by: e.actorName,
        status: e.stepStatus,
        description: e.description,
      })),
    });
  }
  const node = (k: LifecycleStepKey) => nodes.get(k)!;
  const fromRecord = (k: LifecycleStepKey, status: StepStatus, at: Date | null, by: string | null, description: string) => {
    const n = node(k);
    if (n.source) return;
    Object.assign(n, { status, source: "record", at: at ? at.toISOString() : null, by, description });
  };

  // Facts from the records, for steps that happened before tracking existed.
  const reg = facts.registration;
  if (reg) {
    fromRecord("DETAILS_SUBMITTED", "DONE", reg.createdAt, null, `Registration ${reg.referenceNo} submitted`);
    if (reg.statusCode === "APPROVED") {
      fromRecord("HR_APPROVAL", "DONE", reg.reviewedAt, reg.reviewedByName, "Registration approved");
    } else if (reg.statusCode === "REJECTED") {
      fromRecord("HR_APPROVAL", "REJECTED", reg.reviewedAt, reg.reviewedByName, reg.hrRemarks ?? "Registration rejected");
    } else if (reg.statusCode === "CORRECTION_REQUESTED") {
      fromRecord("CORRECTION_REQUIRED", "ACTION_REQUIRED", reg.reviewedAt, reg.reviewedByName, reg.hrRemarks ?? "Correction requested");
    }
  }
  const emp = facts.employee;
  if (emp) {
    if (!reg) {
      // Added by HR / admin directly (or from a job application): there was no
      // self-registration, and creating the record was the HR approval.
      const by = emp.createdByName;
      fromRecord("REGISTRATION_INITIATED", "DONE", emp.createdAt, by, "Employee added by HR (no self-registration)");
      fromRecord("DETAILS_SUBMITTED", "DONE", emp.createdAt, by, "Details entered by HR");
      fromRecord("HR_VERIFICATION", "DONE", emp.createdAt, by, "Verified by HR when the record was created");
      fromRecord("HR_APPROVAL", "DONE", emp.createdAt, by, "Approved by HR when the record was created");
    } else {
      fromRecord("HR_APPROVAL", "DONE", null, null, "Employee record exists (approved before tracking began)");
    }
    // Approval creates the employee; the management step is part of that approval.
    fromRecord("MANAGEMENT_APPROVAL", "DONE", reg?.reviewedAt ?? emp.createdAt, reg?.reviewedByName ?? emp.createdByName, "Completed with the approval (before full tracking)");
  }
  if (facts.qr) {
    fromRecord("QR_CODE_GENERATION", "DONE", facts.qr.createdAt, null, facts.qr.isActive ? "Active QR code on record" : "QR code on record (revoked)");
  }
  if (emp && facts.qr) {
    // An approved employee with a QR code has an ID card: cards are drawn from the
    // record on demand. Approval issues the card, so the on-boarding is complete.
    fromRecord("ID_CARD_GENERATION", "DONE", facts.qr.createdAt, null, "ID card available from the employee record");
    fromRecord("ID_CARD_ISSUED", "DONE", facts.qr.createdAt, null, "Issued on approval (before full tracking)");
  }

  // Derived states.
  const done = (k: LifecycleStepKey) => node(k).status === "DONE";
  if (done("DETAILS_SUBMITTED") && node("REGISTRATION_INITIATED").status === "PENDING") {
    // The submission proves the registration was started; the form-open time is unknown.
    Object.assign(node("REGISTRATION_INITIATED"), { status: "DONE", source: node("DETAILS_SUBMITTED").source, description: "Started (form-open time not recorded)" });
  }
  if (done("HR_APPROVAL") || node("HR_APPROVAL").status === "REJECTED") {
    const hv = node("HR_VERIFICATION");
    if (hv.status !== "DONE") {
      Object.assign(hv, { status: "DONE", source: hv.source ?? node("HR_APPROVAL").source, at: hv.at ?? node("HR_APPROVAL").at, by: hv.by ?? node("HR_APPROVAL").by });
    }
  }
  // A correction is resolved once a resubmission follows it.
  const correction = node("CORRECTION_REQUIRED");
  const resub = node("RESUBMITTED");
  if (correction.at && resub.at && resub.at >= correction.at) correction.status = "DONE";
  if (correction.status === "DONE" && done("HR_APPROVAL")) correction.status = "DONE";
  if (done("ID_CARD_ISSUED")) {
    const issued = node("ID_CARD_ISSUED");
    node("COMPLETED").status = "DONE";
    Object.assign(node("COMPLETED"), { at: issued.at, by: issued.by, source: issued.source });
    for (const stepKey of MAIN_FLOW) {
      const n = node(stepKey);
      if (n.status === "PENDING") {
        Object.assign(n, {
          status: "DONE",
          source: issued.source,
          at: issued.at,
          by: issued.by,
          byRole: issued.byRole,
          description: n.description ?? "Completed as part of approval & card issuance",
        });
      }
    }
  }

  // Current step: an open correction, a rejection, or the first unfinished main step.
  let currentStep: LifecycleStepKey | null = null;
  const rejected = MAIN_FLOW.find((k) => node(k).status === "REJECTED");
  if (correction.status === "ACTION_REQUIRED") currentStep = "CORRECTION_REQUIRED";
  else if (rejected) currentStep = rejected;
  else currentStep = MAIN_FLOW.find((k) => node(k).status !== "DONE") ?? null;
  if (currentStep) node(currentStep).current = true;

  const overallStatus: LifecycleDiagram["overallStatus"] = rejected
    ? "REJECTED"
    : correction.status === "ACTION_REQUIRED" || MAIN_FLOW.some((k) => node(k).status === "ACTION_REQUIRED")
      ? "ACTION_REQUIRED"
      : done("COMPLETED")
        ? "COMPLETED"
        : "IN_PROGRESS";

  // Branch steps are only drawn when the correction loop actually happened.
  const branchUsed = ["CORRECTION_REQUIRED", "DETAILS_UPDATED", "RESUBMITTED"].some((k) => node(k as LifecycleStepKey).source);
  const ordered = LIFECYCLE_STEPS.map((d) => node(d.key)).filter((n) => !n.branch || branchUsed);
  return { nodes: ordered, currentStep, overallStatus };
}
