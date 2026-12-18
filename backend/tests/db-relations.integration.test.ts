/**
 * Regression tests for nested relation loading in the MySQL client.
 *
 * Read-only cross-checks on the shadow database (bsc_hrms_shadow): for real
 * rows, a nested relation must return exactly what a direct query on the
 * child table returns. Skipped when MySQL or the shadow database is missing.
 *
 * Covers three defects fixed on 2026-12-18:
 *  - a nested `select` that omitted the join key returned empty lists;
 *  - nested `take`/`skip` limited the whole batch instead of each parent;
 *  - relations with two candidate foreign keys used the first one found.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.DB_NAME = process.env.RELATION_TEST_DB ?? "bsc_hrms_shadow";

type Client = typeof import("../lib/db");
type Connection = typeof import("../database/connection");

let db: Client["db"];
let connection: Connection;
let available = false;
let parents: number[] = [];

beforeAll(async () => {
  try {
    connection = await import("../database/connection");
    const health = await connection.checkDatabaseHealth();
    if (!health.ok) return;
    db = (await import("../lib/db")).db;
    // Employees with at least two QR tokens make take/skip observable.
    const rows = await connection.query<Array<{ employeeId: number }>>(
      "SELECT employeeId FROM employee_qr_tokens GROUP BY employeeId HAVING COUNT(*) >= 2 ORDER BY employeeId LIMIT 5",
    );
    parents = rows.map((r) => Number(r.employeeId));
    available = parents.length >= 2;
  } catch {
    available = false;
  }
});

afterAll(async () => {
  await connection?.closePool().catch(() => undefined);
});

describe("nested relation loading", () => {
  it("returns child rows even when the nested select omits the join key", async (ctx) => {
    if (!available) ctx.skip();
    const rows = await db.employee.findMany({
      where: { id: { in: parents } },
      select: { id: true, qrTokens: { select: { id: true } } },
    });
    for (const row of rows) {
      const direct = await db.employeeQrToken.findMany({ where: { employeeId: row.id }, select: { id: true } });
      const nested = (row.qrTokens as Array<{ id: number }>).map((t) => t.id).sort((a, b) => a - b);
      expect(nested).toEqual(direct.map((t) => t.id).sort((a, b) => a - b));
      // The key added internally for the join is not returned to the caller.
      for (const token of row.qrTokens as Array<Record<string, unknown>>) expect(token).not.toHaveProperty("employeeId");
    }
  });

  it("applies take and skip to each parent, in the requested order", async (ctx) => {
    if (!available) ctx.skip();
    const rows = await db.employee.findMany({
      where: { id: { in: parents } },
      select: { id: true, qrTokens: { orderBy: { id: "desc" }, skip: 1, take: 1, select: { id: true } } },
    });
    expect(rows).toHaveLength(parents.length);
    for (const row of rows) {
      const direct = await db.employeeQrToken.findMany({ where: { employeeId: row.id }, orderBy: { id: "desc" }, select: { id: true } });
      expect((row.qrTokens as Array<{ id: number }>).map((t) => t.id)).toEqual([direct[1]!.id]);
    }
  });

  it("uses the declared foreign key when a child has two keys back to the parent", async (ctx) => {
    if (!available) ctx.skip();
    const departments = await db.department.findMany({ take: 20, select: { id: true, _count: { select: { historyFrom: true, historyTo: true } } } });
    for (const d of departments) {
      const [from] = await connection.query<Array<{ c: number }>>("SELECT COUNT(*) AS c FROM department_assignment_history WHERE fromDepartmentId = ?", [d.id]);
      const [to] = await connection.query<Array<{ c: number }>>("SELECT COUNT(*) AS c FROM department_assignment_history WHERE toDepartmentId = ?", [d.id]);
      const counts = d._count as { historyFrom: number; historyTo: number };
      expect(counts.historyFrom).toBe(Number(from!.c));
      expect(counts.historyTo).toBe(Number(to!.c));
    }
  });
});
