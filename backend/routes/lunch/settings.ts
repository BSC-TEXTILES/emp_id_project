import { handler, json, parseJson, requireApiUser, HttpError } from "../../lib/http";
import { execute, withTransaction } from "../../database/connection";
import { SETTING_DEFS, cleanCustomFields, ledgerEvent, loadLunchSettings, requestIp, writeLunchAudit } from "../../lib/lunch/common";
import { LUNCH_PERM } from "../../lib/lunch/constants";

export const GET = handler(async () => {
  await requireApiUser(LUNCH_PERM.view);
  const settings = await loadLunchSettings();
  return json({ settings, definitions: Object.fromEntries(Object.entries(SETTING_DEFS).map(([k, d]) => [d.field, { key: k, label: d.label, type: d.type, min: d.min, max: d.max }])) });
});

export const PUT = handler(async (req) => {
  const user = await requireApiUser(LUNCH_PERM.settings);
  const body = await parseJson(req);
  const before = await loadLunchSettings();
  const updates: [string, string][] = [];
  for (const [key, def] of Object.entries(SETTING_DEFS)) {
    if (!(def.field in body)) continue;
    const value = body[def.field];
    if (def.type === "boolean") {
      if (typeof value !== "boolean") throw new HttpError(422, `${def.label} must be on or off`);
      updates.push([key, String(value)]);
    } else if (def.type === "fields") {
      updates.push([key, JSON.stringify(cleanCustomFields(value))]);
    } else {
      const n = Number(value);
      const ok = Number.isFinite(n) && n >= (def.min ?? 0) && n <= (def.max ?? 1e12) && (def.type === "money" ? Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 : Number.isInteger(n));
      if (!ok) throw new HttpError(422, `${def.label} must be ${def.type === "money" ? "an amount" : "a whole number"} between ${def.min} and ${def.max}`);
      updates.push([key, String(n)]);
    }
  }
  if (!updates.length) throw new HttpError(422, "Nothing to save");
  await withTransaction(async (conn) => {
    for (const [key, value] of updates) {
      await execute("INSERT INTO lunch_settings (`key`, `value`, updatedById) VALUES (?,?,?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`), updatedById = VALUES(updatedById)", [key, value, user.id], conn);
    }
    const after = await loadLunchSettings(conn);
    await writeLunchAudit({ action: "SETTINGS_UPDATED", actor: user, before, after, changedFields: updates.map(([k]) => k), ip: requestIp(req) }, conn);
  });
  await ledgerEvent("LUNCH_SETTINGS_UPDATED", `Lunch amount settings changed (${updates.map(([k]) => k).join(", ")})`, "lunch_settings", null, LUNCH_PERM.settings);
  return json({ settings: await loadLunchSettings() });
});
