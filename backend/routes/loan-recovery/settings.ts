import { z } from "zod";
import { query, execute, withTransaction } from "../../database/connection";
import { handler, json, requireApiUser, parseJson, HttpError } from "../../lib/http";
import { ensureDbSynced } from "../../lib/db";
import { can } from "../../lib/auth";
import { broadcast } from "../../lib/realtime";
import { loadLoanSettings, SETTING_DEFS, writeLoanAudit } from "../../lib/loans/recovery/common";
import { PERM, ip } from "./_shared";

export const GET = handler(async () => {
  const user = await requireApiUser(PERM.view);
  await ensureDbSynced().catch(() => undefined);
  const rows = await query<{ key: string; value: string | null; description: string | null; updatedAt: string }[]>(
    "SELECT `key`, `value`, description, DATE_FORMAT(updatedAt, '%Y-%m-%dT%H:%i:%s') AS updatedAt FROM loan_settings WHERE `key` IN (?)",
    [Object.keys(SETTING_DEFS)],
  );
  const effective = await loadLoanSettings();
  return json({
    canManage: can(user, PERM.settings),
    settings: Object.entries(SETTING_DEFS).map(([key, def]) => {
      const row = rows.find((r) => r.key === key);
      return { key, label: def.label, type: def.type, min: def.min ?? null, max: def.max ?? null, description: row?.description ?? null, value: effective[def.field], updatedAt: row?.updatedAt ?? null };
    }),
  });
});

const schema = z.object({ values: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])) });

export const PUT = handler(async (req) => {
  const user = await requireApiUser(PERM.settings);
  const { values } = schema.parse(await parseJson(req));
  const updates: [string, string][] = [];
  for (const [key, raw] of Object.entries(values)) {
    const def = SETTING_DEFS[key];
    if (!def) throw new HttpError(422, `Unknown setting ${key}`);
    if (def.type === "boolean") {
      if (typeof raw !== "boolean" && raw !== "true" && raw !== "false") throw new HttpError(422, `${def.label} must be on or off`);
      updates.push([key, String(raw === true || raw === "true")]);
    } else {
      const n = Number(raw);
      if (!Number.isInteger(n) || n < (def.min ?? 0) || n > (def.max ?? 1e9)) throw new HttpError(422, `${def.label} must be a whole number between ${def.min} and ${def.max}`);
      updates.push([key, String(n)]);
    }
  }
  const before = await loadLoanSettings();
  await withTransaction(async (conn) => {
    for (const [key, value] of updates) {
      await execute(
        "INSERT INTO loan_settings (`key`, `value`, description, dataType, updatedAt) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`), updatedAt = CURRENT_TIMESTAMP(3)",
        [key, value, SETTING_DEFS[key].label, SETTING_DEFS[key].type],
        conn,
      );
    }
    await writeLoanAudit({ actor: user, action: "SETTINGS_UPDATED", entityType: "loan_settings", ip: ip(req), details: { before, changes: Object.fromEntries(updates) } }, conn);
  });
  broadcast("LOAN_UPDATED", { kind: "SETTINGS" });
  return json({ saved: updates.length });
});
