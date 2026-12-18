import { execute, query, withTransaction } from "../database/connection";
import { writeAudit } from "./audit";
import type { SessionUser } from "./auth";
import { isValidIsoDate, todayIst, type DateMode } from "./date";
import { HttpError } from "./http";
import { broadcast } from "./realtime";
import {
  cleanMasterDisplayName,
  DYNAMIC_CATEGORY_MAP,
  getMasterCategoryMeta,
  normalizeMasterName,
  type DynamicMasterCategory,
} from "./dynamic-masters-shared";

export type DynamicMasterItem = {
  id: number;
  category: string;
  name: string;
  code: string | null;
  description: string | null;
  locationId: number | null;
  locationCode: string | null;
  locationName: string | null;
  isActive: boolean;
  businessDate: string;
  dateMode: DateMode;
  createdByName: string | null;
  updatedByName: string | null;
  createdAt: string;
  updatedAt: string;
};

type Row = Record<string, unknown>;

function assertCategory(category: string): DynamicMasterCategory {
  if (!DYNAMIC_CATEGORY_MAP.has(category as DynamicMasterCategory)) {
    throw new HttpError(422, "Unknown master data category");
  }
  return category as DynamicMasterCategory;
}

function serialize(r: Row): DynamicMasterItem {
  return {
    id: Number(r.id),
    category: String(r.category),
    name: String(r.name),
    code: (r.code as string | null) ?? null,
    description: (r.description as string | null) ?? null,
    locationId: r.locationId === null || r.locationId === undefined ? null : Number(r.locationId),
    locationCode: (r.locationCode as string | null) ?? null,
    locationName: (r.locationName as string | null) ?? null,
    isActive: Boolean(Number(r.isActive)),
    businessDate: String(r.businessDate ?? ""),
    dateMode: r.dateMode === "MANUAL" ? "MANUAL" : "AUTO",
    createdByName: (r.createdByName as string | null) ?? null,
    updatedByName: (r.updatedByName as string | null) ?? null,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt ?? ""),
    updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : String(r.updatedAt ?? ""),
  };
}

export async function listDynamicMasters(
  user: SessionUser,
  opts: { category?: string | null; q?: string | null; includeInactive?: boolean; locationId?: number | null; limit?: number },
): Promise<DynamicMasterItem[]> {
  const parts: string[] = ["1=1"];
  const params: unknown[] = [];

  if (opts.category) {
    parts.push("m.category = ?");
    params.push(assertCategory(opts.category));
  }
  if (!opts.includeInactive) {
    parts.push("m.isActive = 1");
  }
  if (user.scopeLocationIds.length) {
    parts.push("(m.locationId IS NULL OR m.locationId IN (?))");
    params.push(user.scopeLocationIds);
  }
  if (opts.locationId) {
    parts.push("(m.locationId IS NULL OR m.locationId = ?)");
    params.push(opts.locationId);
  }
  if (opts.q?.trim()) {
    const like = `%${opts.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    parts.push("(m.name LIKE ? OR m.code LIKE ?)");
    params.push(like, like);
  }

  const limit = Math.min(500, Math.max(10, opts.limit ?? 100));
  const rows = await query<Row[]>(
    `SELECT m.id, m.category, m.name, m.code, m.description, m.locationId,
            loc.code AS locationCode, loc.name AS locationName, m.isActive,
            DATE_FORMAT(m.businessDate, '%Y-%m-%d') AS businessDate, m.dateMode,
            cu.name AS createdByName, uu.name AS updatedByName, m.createdAt, m.updatedAt
       FROM dynamic_masters m
       LEFT JOIN locations loc ON loc.id = m.locationId
       LEFT JOIN users cu ON cu.id = m.createdById
       LEFT JOIN users uu ON uu.id = m.updatedById
      WHERE ${parts.join(" AND ")}
      ORDER BY m.isActive DESC, m.name ASC
      LIMIT ?`,
    [...params, limit],
  );
  return rows.map(serialize);
}

export async function createDynamicMaster(
  user: SessionUser,
  input: {
    category: string;
    name: string;
    code?: string | null;
    description?: string | null;
    locationId?: number | null;
    isActive?: boolean;
    businessDate?: string | null;
    dateMode?: DateMode;
  },
  ip: string,
): Promise<DynamicMasterItem> {
  const category = assertCategory(input.category);
  const meta = getMasterCategoryMeta(category);
  const name = cleanMasterDisplayName(input.name);
  if (name.length < 1 || name.length > 140) {
    throw new HttpError(422, `${meta.label} name must be between 1 and 140 characters`);
  }
  const normalizedName = normalizeMasterName(name);
  const locationId = input.locationId ?? null;
  if (locationId && user.scopeLocationIds.length && !user.scopeLocationIds.includes(locationId)) {
    throw new HttpError(403, "You can only create records for your assigned locations");
  }
  const scopeKey = locationId ? `LOC:${locationId}` : "GLOBAL";
  const dateMode: DateMode = input.dateMode === "MANUAL" ? "MANUAL" : "AUTO";
  const today = todayIst();
  const businessDate = dateMode === "AUTO" ? today : (input.businessDate || today);
  if (!isValidIsoDate(businessDate)) {
    throw new HttpError(422, "Select a valid business date");
  }

  const item = await withTransaction(async (conn) => {
    const existingRows = await query<Row[]>(
      `SELECT m.id, m.category, m.name, m.code, m.description, m.locationId,
              loc.code AS locationCode, loc.name AS locationName, m.isActive,
              DATE_FORMAT(m.businessDate, '%Y-%m-%d') AS businessDate, m.dateMode,
              cu.name AS createdByName, uu.name AS updatedByName, m.createdAt, m.updatedAt
         FROM dynamic_masters m
         LEFT JOIN locations loc ON loc.id = m.locationId
         LEFT JOIN users cu ON cu.id = m.createdById
         LEFT JOIN users uu ON uu.id = m.updatedById
        WHERE m.category = ? AND m.normalizedName = ? AND (m.scopeKey = ? OR m.scopeKey = 'GLOBAL')
        LIMIT 1 FOR UPDATE`,
      [category, normalizedName, scopeKey],
      conn,
    );
    if (existingRows.length) {
      throw new HttpError(409, `This ${meta.label.toLowerCase()} already exists. Please select the existing ${meta.label.toLowerCase()}.`, {
        existing: serialize(existingRows[0]),
      });
    }

    const rawCode = input.code?.trim().toUpperCase().slice(0, 50) || null;
    const res = await execute(
      `INSERT INTO dynamic_masters
        (category, name, normalizedName, code, description, locationId, scopeKey, isActive, businessDate, dateMode, createdById, updatedById)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        category,
        name,
        normalizedName,
        rawCode,
        input.description?.trim().slice(0, 500) || null,
        locationId,
        scopeKey,
        input.isActive === false ? 0 : 1,
        businessDate,
        dateMode,
        user.id,
        user.id,
      ],
      conn,
    );

    const code = rawCode ?? `${meta.codePrefix}-${String(res.insertId).padStart(4, "0")}`;
    if (!rawCode) {
      await execute("UPDATE dynamic_masters SET code = ? WHERE id = ?", [code, res.insertId], conn);
    }

    const [created] = await query<Row[]>(
      `SELECT m.id, m.category, m.name, m.code, m.description, m.locationId,
              loc.code AS locationCode, loc.name AS locationName, m.isActive,
              DATE_FORMAT(m.businessDate, '%Y-%m-%d') AS businessDate, m.dateMode,
              cu.name AS createdByName, uu.name AS updatedByName, m.createdAt, m.updatedAt
         FROM dynamic_masters m
         LEFT JOIN locations loc ON loc.id = m.locationId
         LEFT JOIN users cu ON cu.id = m.createdById
         LEFT JOIN users uu ON uu.id = m.updatedById
        WHERE m.id = ?`,
      [res.insertId],
      conn,
    );
    return serialize(created);
  });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "DYNAMIC_MASTER_CREATED",
    entity: `master:${category}`,
    entityId: item.id,
    details: `${item.name}${item.code ? ` (${item.code})` : ""} · ${item.businessDate} (${item.dateMode})`,
    ip,
  });

  broadcast("METRICS_UPDATED", { entity: `master:${category}`, id: item.id });
  return item;
}

export async function updateDynamicMaster(
  user: SessionUser,
  input: {
    id: number;
    name?: string;
    code?: string | null;
    description?: string | null;
    locationId?: number | null;
    isActive?: boolean;
    businessDate?: string;
    dateMode?: DateMode;
  },
  ip: string,
): Promise<DynamicMasterItem> {
  const [before] = await query<Row[]>(
    `SELECT id, category, name, normalizedName, code, description, locationId, scopeKey, isActive,
            DATE_FORMAT(businessDate, '%Y-%m-%d') AS businessDate, dateMode
       FROM dynamic_masters WHERE id = ?`,
    [input.id],
  );
  if (!before) throw new HttpError(404, "Master record not found");

  const category = String(before.category);
  const meta = getMasterCategoryMeta(category);
  const name = input.name !== undefined ? cleanMasterDisplayName(input.name) : String(before.name);
  if (name.length < 1 || name.length > 140) {
    throw new HttpError(422, `${meta.label} name must be between 1 and 140 characters`);
  }
  const normalizedName = normalizeMasterName(name);
  const locationId = input.locationId !== undefined ? input.locationId : (before.locationId === null ? null : Number(before.locationId));
  const scopeKey = locationId ? `LOC:${locationId}` : "GLOBAL";

  const dateMode: DateMode = input.dateMode ?? (before.dateMode === "MANUAL" ? "MANUAL" : "AUTO");
  const businessDate = input.businessDate ?? String(before.businessDate);
  if (!isValidIsoDate(businessDate)) throw new HttpError(422, "Select a valid business date");

  const dup = await query<Row[]>(
    `SELECT id FROM dynamic_masters WHERE category = ? AND normalizedName = ? AND scopeKey = ? AND id <> ? LIMIT 1`,
    [category, normalizedName, scopeKey, input.id],
  );
  if (dup.length) {
    throw new HttpError(409, `Another ${meta.label.toLowerCase()} named "${name}" already exists.`);
  }

  await execute(
    `UPDATE dynamic_masters
        SET name = ?, normalizedName = ?, code = ?, description = ?, locationId = ?, scopeKey = ?,
            isActive = ?, businessDate = ?, dateMode = ?, updatedById = ?
      WHERE id = ?`,
    [
      name,
      normalizedName,
      input.code !== undefined ? (input.code?.trim().toUpperCase().slice(0, 50) || null) : before.code,
      input.description !== undefined ? (input.description?.trim().slice(0, 500) || null) : before.description,
      locationId,
      scopeKey,
      input.isActive !== undefined ? (input.isActive ? 1 : 0) : Number(before.isActive),
      businessDate,
      dateMode,
      user.id,
      input.id,
    ],
  );

  const [updated] = await query<Row[]>(
    `SELECT m.id, m.category, m.name, m.code, m.description, m.locationId,
            loc.code AS locationCode, loc.name AS locationName, m.isActive,
            DATE_FORMAT(m.businessDate, '%Y-%m-%d') AS businessDate, m.dateMode,
            cu.name AS createdByName, uu.name AS updatedByName, m.createdAt, m.updatedAt
       FROM dynamic_masters m
       LEFT JOIN locations loc ON loc.id = m.locationId
       LEFT JOIN users cu ON cu.id = m.createdById
       LEFT JOIN users uu ON uu.id = m.updatedById
      WHERE m.id = ?`,
    [input.id],
  );

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "DYNAMIC_MASTER_UPDATED",
    entity: `master:${category}`,
    entityId: input.id,
    details: `${String(before.name)} → ${name}`,
    ip,
  });

  broadcast("METRICS_UPDATED", { entity: `master:${category}`, id: input.id });
  return serialize(updated);
}
