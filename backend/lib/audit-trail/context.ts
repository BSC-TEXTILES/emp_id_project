import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import { parseUserAgent } from "./user-agent";

/**
 * Per-request audit context. `handler()` opens one for every API request, so any
 * audit event recorded while serving it inherits the transaction ID, client IP,
 * device and session without every call site passing them around.
 */
export type AuditRequestContext = {
  transactionId: string;
  ip: string | null;
  userAgent: string | null;
  deviceType: string | null;
  browser: string | null;
  os: string | null;
  method: string | null;
  path: string | null;
  /** Set once the route authenticates; used when an event has no explicit actor. */
  actor?: AuditActor | null;
  /** Values a route reports for its export/import (record counts, filters...). */
  notes: Record<string, unknown>;
};

export type AuditActor = {
  id: number;
  name: string;
  roleCode: string;
  sessionId?: string | null;
  permissions?: string[];
};

const storage = new AsyncLocalStorage<AuditRequestContext>();

export function newTransactionId(prefix = "TX"): string {
  const stamp = Date.now().toString(36).toUpperCase();
  return `${prefix}-${stamp}-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
}

export function buildContext(input: {
  ip?: string | null;
  userAgent?: string | null;
  method?: string | null;
  path?: string | null;
  transactionId?: string | null;
}): AuditRequestContext {
  const ua = parseUserAgent(input.userAgent ?? null);
  const supplied = input.transactionId?.trim();
  return {
    // A client-supplied ID is only accepted in a safe shape.
    transactionId: supplied && /^[A-Za-z0-9_-]{6,40}$/.test(supplied) ? supplied : newTransactionId(),
    ip: input.ip && input.ip !== "unknown" ? input.ip.slice(0, 64) : null,
    userAgent: input.userAgent ? input.userAgent.slice(0, 255) : null,
    deviceType: ua.deviceType,
    browser: ua.browser,
    os: ua.os,
    method: input.method ?? null,
    path: input.path ? input.path.slice(0, 255) : null,
    notes: {},
  };
}

export function runWithAuditContext<T>(ctx: AuditRequestContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

export function getAuditContext(): AuditRequestContext | undefined {
  return storage.getStore();
}

/** Records who is acting in the current request (called after authentication). */
export function setAuditActor(actor: AuditActor | null) {
  const ctx = storage.getStore();
  if (ctx) ctx.actor = actor;
}

/** Lets a route report details (e.g. recordCount) that the export tracker records. */
export function noteAudit(values: Record<string, unknown>) {
  const ctx = storage.getStore();
  if (ctx) Object.assign(ctx.notes, values);
}
