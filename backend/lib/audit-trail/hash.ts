import crypto from "node:crypto";

export const GENESIS_HASH = "0".repeat(64);

/** Deterministic JSON: object keys sorted, undefined dropped, dates as ISO strings. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalize(value));
}

function normalize(value: unknown): unknown {
  if (value === undefined) return null;
  if (value === null) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(normalize);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = normalize(v);
    }
    return out;
  }
  return value;
}

/** Fields covered by the chain hash. Anything here that changes later breaks verification. */
export type HashedFields = {
  eventUid: string;
  transactionId: string;
  occurredAt: Date | string;
  category: string;
  eventType: string;
  description: string;
  result: string;
  actorUserId: number | null;
  actorName: string | null;
  actorRole: string | null;
  employeeId: number | null;
  employeeCode: string | null;
  registrationId: number | null;
  locationId: number | null;
  entity: string | null;
  entityId: string | null;
  ip: string | null;
  previousData: unknown;
  updatedData: unknown;
  remarks: string | null;
};

export function hashEvent(prevHash: string, fields: HashedFields): string {
  const occurred = fields.occurredAt instanceof Date ? fields.occurredAt : new Date(fields.occurredAt);
  // Only the listed fields are hashed (rows read back carry extra columns such as id/hash).
  const str = (v: unknown) => (v == null ? null : String(v));
  const payload = canonicalJson({
    eventUid: fields.eventUid,
    transactionId: fields.transactionId,
    category: fields.category,
    eventType: fields.eventType,
    description: fields.description,
    result: fields.result,
    actorName: str(fields.actorName),
    actorRole: str(fields.actorRole),
    employeeCode: str(fields.employeeCode),
    entity: str(fields.entity),
    entityId: str(fields.entityId),
    ip: str(fields.ip),
    remarks: str(fields.remarks),
    occurredAt: occurred.toISOString(),
    actorUserId: fields.actorUserId == null ? null : Number(fields.actorUserId),
    employeeId: fields.employeeId == null ? null : Number(fields.employeeId),
    registrationId: fields.registrationId == null ? null : Number(fields.registrationId),
    locationId: fields.locationId == null ? null : Number(fields.locationId),
    previousData: parseMaybeJson(fields.previousData),
    updatedData: parseMaybeJson(fields.updatedData),
  });
  return crypto.createHash("sha256").update(prevHash).update("|").update(payload).digest("hex");
}

/** JSON columns come back parsed from mysql2, but may be strings on some servers. */
export function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== "string") return value ?? null;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}
