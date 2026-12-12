import { query } from "../db";
import { GENESIS_HASH, hashEvent } from "./hash";

export type IntegrityReport = {
  ok: boolean;
  checked: number;
  firstEventId: number | null;
  lastEventId: number | null;
  headMatches: boolean;
  problems: { eventId: number; issue: string }[];
  checkedAt: string;
};

export type ChainRow = {
  id: number;
  eventUid: string;
  transactionId: string;
  occurredAt: Date;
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
  prevHash: string;
  hash: string;
};

/**
 * Recomputes every hash in the ledger and checks each row links to the one
 * before it. An edited row fails its own hash; a deleted or inserted row breaks
 * the link; a deleted tail no longer matches the chain head.
 */
export async function verifyChain(maxProblems = 50): Promise<IntegrityReport> {
  const problems: IntegrityReport["problems"] = [];
  let expectedPrev = GENESIS_HASH;
  let lastId = 0;
  let checked = 0;
  let firstEventId: number | null = null;
  const batch = 2000;
  // Verify up to the committed head; events written meanwhile are left for the next run.
  const head = await query<{ lastEventId: number; lastHash: string }[]>(
    "SELECT lastEventId, lastHash FROM audit_chain_state WHERE id = 1",
  );
  const headId = Number(head[0]?.lastEventId ?? 0);

  for (;;) {
    const rows = await query<ChainRow[]>(
      `SELECT id, eventUid, transactionId, occurredAt, category, eventType, description, result, actorUserId, actorName,
              actorRole, employeeId, employeeCode, registrationId, locationId, entity, entityId, ip, previousData,
              updatedData, remarks, prevHash, hash
         FROM audit_transaction_logs WHERE id > ? AND id <= ? ORDER BY id ASC LIMIT ?`,
      [lastId, headId, batch],
    );
    if (!rows.length) break;
    const result = checkRows(rows, expectedPrev, maxProblems - problems.length);
    problems.push(...result.problems);
    firstEventId ??= result.firstId;
    expectedPrev = result.lastHash;
    lastId = result.lastId ?? lastId;
    checked += rows.length;
    if (rows.length < batch) break;
  }

  const headMatches = !head[0] ? checked === 0 : Number(head[0].lastEventId) === lastId && head[0].lastHash === expectedPrev;
  if (!headMatches && problems.length < maxProblems) {
    problems.push({ eventId: lastId, issue: "Chain head does not match the last record: records at the end were removed" });
  }
  return {
    ok: problems.length === 0,
    checked,
    firstEventId,
    lastEventId: lastId || null,
    headMatches,
    problems,
    checkedAt: new Date().toISOString(),
  };
}

/** Pure chain check over consecutive rows (oldest first), starting from `prevHash`. */
export function checkRows(rows: ChainRow[], prevHash: string, maxProblems = 50) {
  const problems: { eventId: number; issue: string }[] = [];
  let expected = prevHash;
  let lastId: number | null = null;
  let firstId: number | null = null;
  for (const row of rows) {
    const id = Number(row.id);
    firstId ??= id;
    if (row.prevHash !== expected && problems.length < maxProblems) {
      problems.push({ eventId: id, issue: "Chain link broken: a preceding record was removed, inserted or altered" });
    }
    if (hashEvent(row.prevHash, row) !== row.hash && problems.length < maxProblems) {
      problems.push({ eventId: id, issue: "Record content does not match its hash: the record was modified" });
    }
    expected = row.hash;
    lastId = id;
  }
  return { problems, lastHash: expected, lastId, firstId };
}
