import { z } from "zod";
import { query, execute } from "../../database/connection";
import { handler, json, requireApiUser, parseJson } from "../../lib/http";
import { ensureDbSynced } from "../../lib/db";
import { broadcast } from "../../lib/realtime";
import { num } from "../../lib/loans/recovery/common";
import { triggerLoanAlertScan, runLoanAlertScan } from "../../lib/loans/recovery/notifications";
import { PERM, intParam } from "./_shared";

const TYPES = ["DUE_SOON", "OVERDUE", "IMPORT_COMPLETED", "IMPORT_INVALID_ROWS", "IMPORT_REVERSED", "BALANCE_UPDATED", "RECOVERY_RECORDED", "LOAN_COMPLETED", "PARTIAL_RECOVERY", "MISSING_UPLOAD"];

export const GET = handler(async (req) => {
  const user = await requireApiUser(PERM.notifications);
  await ensureDbSynced().catch(() => undefined);
  if (req.nextUrl.searchParams.get("scan") === "1") await runLoanAlertScan({ force: true });
  else triggerLoanAlertScan();
  const sp = req.nextUrl.searchParams;
  const filter = sp.get("filter") ?? "all";
  const type = sp.get("type");
  const page = intParam(req, "page", { min: 1 }) ?? 1;
  const pageSize = intParam(req, "pageSize", { min: 1, max: 100 }) ?? 25;
  const where = ["n.recipientUserId = ?"];
  const params: unknown[] = [user.id];
  if (filter === "unread") where.push("n.isRead = 0");
  if (filter === "unacknowledged") where.push("n.acknowledgedAt IS NULL");
  if (type && TYPES.includes(type)) {
    where.push("n.type = ?");
    params.push(type);
  }
  const items = await query<Record<string, unknown>[]>(
    `SELECT n.id, n.type, n.severity, n.title, n.message, n.employeeId, n.loanId, n.importId, n.employeeCode, n.employeeName, n.employeeMobile,
            n.locationName, n.amountDue, DATE_FORMAT(n.dueDate, '%Y-%m-%d') AS dueDate, n.outstandingBalance, n.paymentStatus, n.link, n.isRead,
            DATE_FORMAT(n.readAt, '%Y-%m-%dT%H:%i:%s') AS readAt, DATE_FORMAT(n.acknowledgedAt, '%Y-%m-%dT%H:%i:%s') AS acknowledgedAt,
            n.acknowledgementNote, DATE_FORMAT(n.createdAt, '%Y-%m-%dT%H:%i:%s') AS createdAt
       FROM loan_notifications n WHERE ${where.join(" AND ")}
      ORDER BY n.createdAt DESC, n.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  const [{ total }] = await query<{ total: number | string }[]>(`SELECT COUNT(*) AS total FROM loan_notifications n WHERE ${where.join(" AND ")}`, params);
  const [counts] = await query<{ unread: number | string; unacknowledged: number | string; all: number | string }[]>(
    "SELECT SUM(isRead = 0) AS unread, SUM(acknowledgedAt IS NULL) AS unacknowledged, COUNT(*) AS `all` FROM loan_notifications WHERE recipientUserId = ?",
    [user.id],
  );
  const byType = await query<{ type: string; n: number | string }[]>(
    "SELECT type, SUM(isRead = 0) AS n FROM loan_notifications WHERE recipientUserId = ? GROUP BY type",
    [user.id],
  );
  return json({
    items: items.map((n) => ({
      ...n,
      isRead: Boolean(num(n.isRead)),
      amountDue: n.amountDue === null ? null : num(n.amountDue),
      outstandingBalance: n.outstandingBalance === null ? null : num(n.outstandingBalance),
    })),
    total: num(total),
    page,
    pageSize,
    counts: { unread: num(counts?.unread), unacknowledged: num(counts?.unacknowledged), all: num(counts?.all) },
    unreadByType: Object.fromEntries(byType.map((b) => [b.type, num(b.n)])),
  });
});

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("read"), ids: z.array(z.number().int().positive()).min(1).max(500) }),
  z.object({ action: z.literal("unread"), ids: z.array(z.number().int().positive()).min(1).max(500) }),
  z.object({ action: z.literal("read_all") }),
  z.object({ action: z.literal("acknowledge"), ids: z.array(z.number().int().positive()).min(1).max(500), note: z.string().trim().max(500).optional() }),
]);

export const POST = handler(async (req) => {
  const user = await requireApiUser(PERM.notifications);
  const input = schema.parse(await parseJson(req));
  let changed = 0;
  // Every statement is limited to the caller's own notifications.
  if (input.action === "read_all") {
    changed = (await execute("UPDATE loan_notifications SET isRead = 1, readAt = CURRENT_TIMESTAMP(3) WHERE recipientUserId = ? AND isRead = 0", [user.id])).affectedRows;
  } else if (input.action === "read") {
    changed = (await execute("UPDATE loan_notifications SET isRead = 1, readAt = COALESCE(readAt, CURRENT_TIMESTAMP(3)) WHERE recipientUserId = ? AND id IN (?)", [user.id, input.ids])).affectedRows;
  } else if (input.action === "unread") {
    changed = (await execute("UPDATE loan_notifications SET isRead = 0, readAt = NULL WHERE recipientUserId = ? AND id IN (?)", [user.id, input.ids])).affectedRows;
  } else {
    changed = (
      await execute(
        "UPDATE loan_notifications SET acknowledgedAt = CURRENT_TIMESTAMP(3), acknowledgementNote = ?, isRead = 1, readAt = COALESCE(readAt, CURRENT_TIMESTAMP(3)) WHERE recipientUserId = ? AND id IN (?) AND acknowledgedAt IS NULL",
        [input.note ?? null, user.id, input.ids],
      )
    ).affectedRows;
  }
  broadcast("LOAN_NOTIFICATION", { userId: user.id, changed });
  return json({ changed });
});
