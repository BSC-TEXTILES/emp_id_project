import { randomUUID } from "node:crypto";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { execute, getPool, query, queryOne, withTransaction } from "./connection";
import rawMetadata from "./metadata.json";
import type { TypedModels } from "./client-interface";

type RelationMeta = {
  field: string;
  target: string;
  kind: "belongsTo" | "hasMany" | "hasOne";
  fk?: string;
  ref?: string;
};

type ModelMeta = {
  table: string;
  /** Primary key column, or the columns of a composite primary key (e.g. ["teamId", "grant"]). */
  pk: string | string[];
  /** Set when the app (not MySQL) must generate the primary key value on insert. */
  generatedId?: "uuid";
  fields: string[];
  jsonFields: string[];
  boolFields: string[];
  decimalFields: string[];
  relations: RelationMeta[];
};

const MODELS = rawMetadata as Record<string, ModelMeta>;

// Map camelCase model accessors (e.g. "employee", "employeeRegistration") to PascalCase model names
const MODEL_BY_ACCESSOR = new Map<string, string>();
for (const name of Object.keys(MODELS)) {
  const camel = name[0].toLowerCase() + name.slice(1);
  MODEL_BY_ACCESSOR.set(camel, name);
  MODEL_BY_ACCESSOR.set(name, name);
}

/** All primary key columns of a model (one entry unless the key is composite). */
function pkCols(meta: ModelMeta): string[] {
  return Array.isArray(meta.pk) ? meta.pk : [meta.pk];
}

/** The single primary key column; relation lookups by parent key need one. */
/** Adds `key` to a nested select that omits it; reports whether it was added. */
function withJoinKey(opts: Record<string, any>, key: string): { opts: Record<string, any>; injected: boolean } {
  const select = opts.select;
  if (!select || typeof select !== "object" || select[key]) return { opts, injected: false };
  return { opts: { ...opts, select: { ...select, [key]: true } }, injected: true };
}

/**
 * Column on the target model that points back to the owner of a hasMany /
 * hasOne relation. An explicit `fk` in the metadata wins; otherwise the single
 * belongsTo on the target that points at the owner is used. Relations whose
 * target has several keys back to the owner must declare `fk` explicitly.
 */
function inverseKey(rel: RelationMeta, ownerModel: string): { fk: string; ref: string | undefined } | null {
  const targetMeta = MODELS[rel.target];
  if (!targetMeta) return null;
  if (rel.fk) return { fk: rel.fk, ref: undefined };
  const backRel = targetMeta.relations.find((r) => r.target === ownerModel && r.fk);
  return backRel?.fk ? { fk: backRel.fk, ref: backRel.ref } : null;
}

function singlePk(meta: ModelMeta): string {
  if (Array.isArray(meta.pk)) {
    throw new Error(`Table ${meta.table} has a composite primary key (${meta.pk.join(", ")}); it cannot be the parent of a relation`);
  }
  return meta.pk;
}

/** A where clause that identifies `row` by its primary key column(s). */
function pkWhere(meta: ModelMeta, row: Record<string, any>): Record<string, unknown> {
  const where: Record<string, unknown> = {};
  for (const col of pkCols(meta)) where[col] = row[col];
  return where;
}

function escId(name: string): string {
  return `\`${name.replace(/`/g, "``")}\``;
}

function toSqlValue(val: unknown, isJson = false): unknown {
  if (val === undefined || val === null) return null;
  if (isJson) return typeof val === "string" ? val : JSON.stringify(val);
  if (val instanceof Date) return val;
  if (typeof val === "boolean") return val ? 1 : 0;
  if (typeof val === "bigint") return Number(val);
  return val;
}

function hydrateRow(meta: ModelMeta, row: Record<string, unknown>): Record<string, any> {
  const out: Record<string, any> = { ...row };
  for (const bf of meta.boolFields) {
    if (bf in out && out[bf] !== null && out[bf] !== undefined) {
      out[bf] = Boolean(out[bf]);
    }
  }
  for (const jf of meta.jsonFields) {
    if (jf in out && typeof out[jf] === "string") {
      try {
        out[jf] = JSON.parse(out[jf] as string);
      } catch {
        // leave as string
      }
    }
  }
  return out;
}

function buildWhere(
  meta: ModelMeta,
  where: Record<string, any> | undefined,
  params: unknown[],
  alias?: string,
): string {
  if (!where || Object.keys(where).length === 0) return "1=1";
  const prefix = alias ? `${escId(alias)}.` : "";
  const parts: string[] = [];

  for (const [key, val] of Object.entries(where)) {
    if (val === undefined) continue;

    if (key === "AND") {
      const list = Array.isArray(val) ? val : [val];
      const sub = list.map((w) => buildWhere(meta, w, params, alias)).filter((s) => s !== "1=1");
      if (sub.length > 0) parts.push(`(${sub.join(" AND ")})`);
      continue;
    }

    if (key === "OR") {
      const list = Array.isArray(val) ? val : [val];
      const sub = list.map((w) => buildWhere(meta, w, params, alias));
      if (sub.length > 0) parts.push(`(${sub.join(" OR ")})`);
      continue;
    }

    if (key === "NOT") {
      const list = Array.isArray(val) ? val : [val];
      const sub = list.map((w) => `NOT (${buildWhere(meta, w, params, alias)})`);
      if (sub.length > 0) parts.push(`(${sub.join(" AND ")})`);
      continue;
    }

    // Check if key is a relation filter
    const rel = meta.relations.find((r) => r.field === key);
    if (rel && val !== null && typeof val === "object") {
      const targetMeta = MODELS[rel.target];
      if (!targetMeta) continue;

      if (rel.kind === "belongsTo" && rel.fk && rel.ref) {
        const subSql = buildWhere(targetMeta, val.is ?? val, params);
        parts.push(
          `${prefix}${escId(rel.fk)} IN (SELECT ${escId(rel.ref)} FROM ${escId(targetMeta.table)} WHERE ${subSql})`,
        );
      } else if (rel.kind === "hasMany" || rel.kind === "hasOne") {
        const fkCol = inverseKey(rel, getModelName(meta))?.fk ?? `${meta.table.replace(/s$/, "")}Id`;
        if ("some" in val) {
          const subSql = buildWhere(targetMeta, val.some, params);
          parts.push(
            `${prefix}${escId(singlePk(meta))} IN (SELECT ${escId(fkCol)} FROM ${escId(targetMeta.table)} WHERE ${subSql})`,
          );
        } else if ("none" in val) {
          // NOT IN over a set containing NULL matches nothing, so NULL keys are excluded.
          const subSql = buildWhere(targetMeta, val.none, params);
          parts.push(
            `${prefix}${escId(singlePk(meta))} NOT IN (SELECT ${escId(fkCol)} FROM ${escId(targetMeta.table)} WHERE ${escId(fkCol)} IS NOT NULL AND (${subSql}))`,
          );
        } else if ("is" in val) {
          if (val.is === null) {
            parts.push(
              `${prefix}${escId(singlePk(meta))} NOT IN (SELECT ${escId(fkCol)} FROM ${escId(targetMeta.table)} WHERE ${escId(fkCol)} IS NOT NULL)`,
            );
          } else {
            const subSql = buildWhere(targetMeta, val.is, params);
            parts.push(
              `${prefix}${escId(singlePk(meta))} IN (SELECT ${escId(fkCol)} FROM ${escId(targetMeta.table)} WHERE ${subSql})`,
            );
          }
        }
      }
      continue;
    }

    // Compound unique key object (e.g. roleId_permissionKey: { roleId: 1, permissionKey: "x" })
    if (!meta.fields.includes(key) && val && typeof val === "object" && !Array.isArray(val) && !(val instanceof Date)) {
      const subParts: string[] = [];
      for (const [subK, subV] of Object.entries(val)) {
        if (meta.fields.includes(subK)) {
          params.push(toSqlValue(subV));
          subParts.push(`${prefix}${escId(subK)} = ?`);
        }
      }
      if (subParts.length > 0) parts.push(`(${subParts.join(" AND ")})`);
      continue;
    }

    const col = `${prefix}${escId(key)}`;

    if (val === null) {
      parts.push(`${col} IS NULL`);
    } else if (typeof val === "object" && !Array.isArray(val) && !(val instanceof Date)) {
      if ("equals" in val) {
        if (val.equals === null) parts.push(`${col} IS NULL`);
        else {
          params.push(toSqlValue(val.equals));
          parts.push(`${col} = ?`);
        }
      }
      if ("not" in val) {
        if (val.not === null) parts.push(`${col} IS NOT NULL`);
        else {
          params.push(toSqlValue(val.not));
          parts.push(`(${col} IS NULL OR ${col} != ?)`);
        }
      }
      if ("in" in val && Array.isArray(val.in)) {
        if (val.in.length === 0) {
          parts.push("1=0");
        } else {
          const placeholders = val.in.map(() => "?").join(", ");
          for (const item of val.in) params.push(toSqlValue(item));
          parts.push(`${col} IN (${placeholders})`);
        }
      }
      if ("notIn" in val && Array.isArray(val.notIn)) {
        if (val.notIn.length > 0) {
          const placeholders = val.notIn.map(() => "?").join(", ");
          for (const item of val.notIn) params.push(toSqlValue(item));
          parts.push(`(${col} IS NULL OR ${col} NOT IN (${placeholders}))`);
        }
      }
      if ("contains" in val && val.contains !== undefined) {
        params.push(`%${String(val.contains)}%`);
        parts.push(`${col} LIKE ?`);
      }
      if ("startsWith" in val && val.startsWith !== undefined) {
        params.push(`${String(val.startsWith)}%`);
        parts.push(`${col} LIKE ?`);
      }
      if ("endsWith" in val && val.endsWith !== undefined) {
        params.push(`%${String(val.endsWith)}`);
        parts.push(`${col} LIKE ?`);
      }
      if ("gt" in val && val.gt !== undefined) {
        params.push(toSqlValue(val.gt));
        parts.push(`${col} > ?`);
      }
      if ("gte" in val && val.gte !== undefined) {
        params.push(toSqlValue(val.gte));
        parts.push(`${col} >= ?`);
      }
      if ("lt" in val && val.lt !== undefined) {
        params.push(toSqlValue(val.lt));
        parts.push(`${col} < ?`);
      }
      if ("lte" in val && val.lte !== undefined) {
        params.push(toSqlValue(val.lte));
        parts.push(`${col} <= ?`);
      }
    } else {
      params.push(toSqlValue(val));
      parts.push(`${col} = ?`);
    }
  }

  return parts.length > 0 ? parts.join(" AND ") : "1=1";
}

function getModelName(meta: ModelMeta): string {
  for (const [k, v] of Object.entries(MODELS)) {
    if (v === meta) return k;
  }
  return "";
}

function buildOrderBy(orderBy: any): string {
  if (!orderBy) return "";
  const list = Array.isArray(orderBy) ? orderBy : [orderBy];
  const clauses: string[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    for (const [k, dir] of Object.entries(item)) {
      if (typeof dir === "string" && (dir.toLowerCase() === "asc" || dir.toLowerCase() === "desc")) {
        clauses.push(`${escId(k)} ${dir.toUpperCase()}`);
      }
    }
  }
  return clauses.length > 0 ? `ORDER BY ${clauses.join(", ")}` : "";
}

export class ModelDelegate {
  constructor(
    private readonly modelName: string,
    private readonly conn?: PoolConnection,
  ) {}

  private get meta(): ModelMeta {
    return MODELS[this.modelName];
  }

  private async resolveRelations(rows: Record<string, any>[], includeOrSelect: any): Promise<Record<string, any>[]> {
    if (!includeOrSelect || rows.length === 0) return rows;

    const entries = Object.entries(includeOrSelect).filter(([, v]) => v && v !== false);
    for (const [key, spec] of entries) {
      if (key === "_count" && typeof spec === "object") {
        const countSpec = (spec as any).select ?? spec;
        for (const row of rows) {
          row._count = row._count ?? {};
        }
        for (const [relKey, enabled] of Object.entries(countSpec)) {
          if (!enabled) continue;
          const rel = this.meta.relations.find((r) => r.field === relKey);
          if (!rel) continue;
          const targetMeta = MODELS[rel.target];
          const fkCol = inverseKey(rel, this.modelName)?.fk;
          if (!targetMeta || !fkCol) continue;
          const ids = rows.map((r) => r[singlePk(this.meta)]).filter((v) => v !== null && v !== undefined);
          if (ids.length === 0) {
            for (const row of rows) row._count[relKey] = 0;
            continue;
          }
          const placeholders = ids.map(() => "?").join(", ");
          const counts = await query<RowDataPacket[]>(
            `SELECT ${escId(fkCol)} AS k, COUNT(*) AS c FROM ${escId(targetMeta.table)} WHERE ${escId(fkCol)} IN (${placeholders}) GROUP BY ${escId(fkCol)}`,
            ids,
            this.conn,
          );
          const map = new Map(counts.map((c) => [c.k, Number(c.c)]));
          for (const row of rows) {
            row._count[relKey] = map.get(row[singlePk(this.meta)]) ?? 0;
          }
        }
        continue;
      }

      const rel = this.meta.relations.find((r) => r.field === key);
      if (!rel) continue;
      const targetMeta = MODELS[rel.target];
      if (!targetMeta) continue;
      const targetDelegate = new ModelDelegate(rel.target, this.conn);
      const subOpts: Record<string, any> = typeof spec === "object" && spec !== null ? spec : {};

      if (rel.kind === "belongsTo" && rel.fk && rel.ref) {
        const fkVals = [...new Set(rows.map((r) => r[rel.fk!]).filter((v) => v !== null && v !== undefined))];
        if (fkVals.length === 0) {
          for (const row of rows) row[key] = null;
          continue;
        }
        // The join key must be loaded even when the caller's select omits it.
        const { opts, injected } = withJoinKey(subOpts, rel.ref);
        const related = await targetDelegate.findMany({
          ...opts,
          where: { ...(opts.where ?? {}), [rel.ref]: { in: fkVals } },
        });
        const map = new Map(related.map((item) => [item[rel.ref!], item]));
        if (injected) for (const item of related) delete item[rel.ref];
        for (const row of rows) {
          row[key] = row[rel.fk!] !== null && row[rel.fk!] !== undefined ? map.get(row[rel.fk!]) ?? null : null;
        }
      } else if (rel.kind === "hasMany" || rel.kind === "hasOne") {
        const fkCol = inverseKey(rel, this.modelName)?.fk;
        if (!fkCol) continue;
        const pkVals = [...new Set(rows.map((r) => r[singlePk(this.meta)]).filter((v) => v !== null && v !== undefined))];
        if (pkVals.length === 0) {
          for (const row of rows) row[key] = rel.kind === "hasMany" ? [] : null;
          continue;
        }
        // skip/take apply to each parent's list (as in Prisma), not to the batch.
        const { skip, take, ...rest } = subOpts;
        const { opts, injected } = withJoinKey(rest, fkCol);
        const related = await targetDelegate.findMany({
          ...opts,
          where: { ...(opts.where ?? {}), [fkCol]: { in: pkVals } },
        });
        const grouped = new Map<unknown, any[]>();
        for (const item of related) {
          const list = grouped.get(item[fkCol]) ?? [];
          list.push(item);
          grouped.set(item[fkCol], list);
        }
        if (injected) for (const item of related) delete item[fkCol];
        const from = typeof skip === "number" && skip > 0 ? skip : 0;
        const limit = rel.kind === "hasOne" ? 1 : typeof take === "number" && take >= 0 ? take : undefined;
        for (const row of rows) {
          const full = grouped.get(row[singlePk(this.meta)]) ?? [];
          const list = limit === undefined ? full.slice(from) : full.slice(from, from + limit);
          row[key] = rel.kind === "hasMany" ? list : list[0] ?? null;
        }
      }
    }

    return rows;
  }

  async findMany(args: Record<string, any> = {}): Promise<any[]> {
    const params: unknown[] = [];
    const whereSql = buildWhere(this.meta, args.where, params);
    const orderSql = buildOrderBy(args.orderBy);

    let cols = "*";
    if (args.select && typeof args.select === "object") {
      const selectedCols = Object.entries(args.select)
        .filter(([k, v]) => v === true && this.meta.fields.includes(k))
        .map(([k]) => escId(k));
      if (selectedCols.length > 0) {
        // Also fetch the key columns that selected relations are resolved through:
        // the primary key (for has-many / _count) and each selected belongs-to foreign key.
        const needed = [...pkCols(this.meta)];
        for (const [k, v] of Object.entries(args.select)) {
          if (!v) continue;
          const rel = this.meta.relations.find((r) => r.field === k);
          if (rel?.kind === "belongsTo" && rel.fk) needed.push(rel.fk);
        }
        for (const col of needed) {
          if (this.meta.fields.includes(col) && !selectedCols.includes(escId(col))) selectedCols.push(escId(col));
        }
        cols = selectedCols.join(", ");
      }
    }

    let sql = `SELECT ${cols} FROM ${escId(this.meta.table)} WHERE ${whereSql} ${orderSql}`;
    if (typeof args.take === "number") {
      sql += ` LIMIT ${Math.max(0, Math.floor(args.take))}`;
      if (typeof args.skip === "number" && args.skip > 0) {
        sql += ` OFFSET ${Math.floor(args.skip)}`;
      }
    } else if (typeof args.skip === "number" && args.skip > 0) {
      sql += ` LIMIT 18446744073709551615 OFFSET ${Math.floor(args.skip)}`;
    }

    const rawRows = await query<RowDataPacket[]>(sql, params, this.conn);
    const hydrated = rawRows.map((r) => hydrateRow(this.meta, r));
    await this.resolveRelations(hydrated, args.include ?? args.select);
    return hydrated;
  }

  async findFirst(args: Record<string, any> = {}): Promise<any | null> {
    const rows = await this.findMany({ ...args, take: 1 });
    return rows[0] ?? null;
  }

  async findUnique(args: Record<string, any>): Promise<any | null> {
    return this.findFirst(args);
  }

  async findUniqueOrThrow(args: Record<string, any>): Promise<any> {
    const row = await this.findFirst(args);
    if (!row) throw new Error(`${this.modelName} record not found`);
    return row;
  }

  async count(args: Record<string, any> = {}): Promise<number> {
    const params: unknown[] = [];
    const whereSql = buildWhere(this.meta, args.where, params);
    const row = await queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM ${escId(this.meta.table)} WHERE ${whereSql}`,
      params,
      this.conn,
    );
    return Number(row?.cnt ?? 0);
  }

  async groupBy(args: Record<string, any>): Promise<any[]> {
    const by: string[] = Array.isArray(args.by) ? args.by : [args.by];
    const params: unknown[] = [];
    const whereSql = buildWhere(this.meta, args.where, params);
    const selectParts = by.map((c) => escId(c));
    if (args._count) {
      if (args._count === true || args._count._all) {
        selectParts.push("COUNT(*) AS `_count_all`");
      }
    }
    const groupSql = by.map((c) => escId(c)).join(", ");
    const rows = await query<RowDataPacket[]>(
      `SELECT ${selectParts.join(", ")} FROM ${escId(this.meta.table)} WHERE ${whereSql} GROUP BY ${groupSql}`,
      params,
      this.conn,
    );
    return rows.map((r) => {
      const out: Record<string, any> = { ...r };
      if ("_count_all" in out) {
        out._count = { _all: Number(out._count_all) };
        delete out._count_all;
      }
      return out;
    });
  }

  async aggregate(args: Record<string, any>): Promise<any> {
    const params: unknown[] = [];
    const whereSql = buildWhere(this.meta, args.where, params);
    const selectParts: string[] = [];
    if (args._count) selectParts.push("COUNT(*) AS `_count_all`");
    if (args._sum) {
      for (const k of Object.keys(args._sum)) {
        selectParts.push(`SUM(${escId(k)}) AS ${escId(`_sum_${k}`)}`);
      }
    }
    if (args._max) {
      for (const k of Object.keys(args._max)) {
        selectParts.push(`MAX(${escId(k)}) AS ${escId(`_max_${k}`)}`);
      }
    }
    if (args._min) {
      for (const k of Object.keys(args._min)) {
        selectParts.push(`MIN(${escId(k)}) AS ${escId(`_min_${k}`)}`);
      }
    }
    if (selectParts.length === 0) selectParts.push("COUNT(*) AS `_count_all`");

    const row = await queryOne<RowDataPacket>(
      `SELECT ${selectParts.join(", ")} FROM ${escId(this.meta.table)} WHERE ${whereSql}`,
      params,
      this.conn,
    );
    const res: Record<string, any> = {};
    if (args._count) res._count = Number(row?._count_all ?? 0);
    if (args._sum) {
      res._sum = {};
      for (const k of Object.keys(args._sum)) res._sum[k] = row?.[`_sum_${k}`] ?? null;
    }
    if (args._max) {
      res._max = {};
      for (const k of Object.keys(args._max)) res._max[k] = row?.[`_max_${k}`] ?? null;
    }
    if (args._min) {
      res._min = {};
      for (const k of Object.keys(args._min)) res._min[k] = row?.[`_min_${k}`] ?? null;
    }
    return res;
  }

  /**
   * Fills the values the old ORM generated on the client: `updatedAt` (no column
   * default in the schema) and app-generated string ids such as `sessions.id`.
   */
  private withInsertDefaults(data: Record<string, any>): Record<string, any> {
    const out = { ...data };
    if (this.meta.fields.includes("updatedAt") && (out.updatedAt === undefined || out.updatedAt === null)) {
      out.updatedAt = new Date();
    }
    if (this.meta.generatedId === "uuid") {
      const pk = singlePk(this.meta);
      if (out[pk] === undefined || out[pk] === null) out[pk] = randomUUID();
    }
    return out;
  }

  async create(args: Record<string, any>): Promise<any> {
    const data = this.withInsertDefaults(args.data ?? {});
    const cols: string[] = [];
    const vals: unknown[] = [];
    const nestedCreates: Array<{ rel: RelationMeta; payload: any }> = [];

    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) continue;
      if (this.meta.fields.includes(k)) {
        cols.push(escId(k));
        vals.push(toSqlValue(v, this.meta.jsonFields.includes(k)));
      } else {
        const rel = this.meta.relations.find((r) => r.field === k);
        if (rel && v && typeof v === "object") {
          if (rel.kind === "belongsTo" && rel.fk && "connect" in v && (v as any).connect) {
            const refCol = rel.ref ?? "id";
            cols.push(escId(rel.fk));
            vals.push((v as any).connect[refCol]);
          } else if ((rel.kind === "hasMany" || rel.kind === "hasOne") && "create" in v) {
            nestedCreates.push({ rel, payload: (v as any).create });
          }
        }
      }
    }

    const placeholders = cols.map(() => "?").join(", ");
    const result = await execute(
      `INSERT INTO ${escId(this.meta.table)} (${cols.join(", ")}) VALUES (${placeholders})`,
      vals,
      this.conn,
    );

    // Identify the new row by its primary key. A single auto-increment key comes
    // from insertId; a composite (or app-supplied) key comes from the inserted data.
    const keyWhere: Record<string, unknown> = {};
    for (const col of pkCols(this.meta)) keyWhere[col] = data[col] ?? (Array.isArray(this.meta.pk) ? undefined : result.insertId);
    const missing = pkCols(this.meta).filter((col) => keyWhere[col] === undefined || keyWhere[col] === null);
    if (missing.length > 0) {
      throw new Error(`${this.modelName}.create: missing primary key value(s) for ${missing.join(", ")}`);
    }

    for (const nc of nestedCreates) {
      const targetMeta = MODELS[nc.rel.target];
      const inverse = inverseKey(nc.rel, this.modelName);
      if (!targetMeta || !inverse) continue;
      const refCol = inverse.ref ?? singlePk(this.meta);
      const parentKey = keyWhere[refCol] ?? data[refCol];
      const targetDelegate = new ModelDelegate(nc.rel.target, this.conn);
      const items = Array.isArray(nc.payload) ? nc.payload : [nc.payload];
      for (const item of items) {
        await targetDelegate.create({ data: { ...item, [inverse.fk]: parentKey } });
      }
    }

    return this.findFirst({
      where: keyWhere,
      include: args.include,
      select: args.select,
    });
  }

  async createMany(args: { data: Record<string, any>[]; skipDuplicates?: boolean }): Promise<{ count: number }> {
    const items = (args.data ?? []).map((item) => this.withInsertDefaults(item));
    if (items.length === 0) return { count: 0 };
    // Union of keys across all rows, so a field present only on later rows is not dropped.
    const cols = [...new Set(items.flatMap((item) => Object.keys(item)))].filter(
      (k) => this.meta.fields.includes(k) && items.some((item) => item[k] !== undefined),
    );
    const vals: unknown[] = [];
    const rowPlaceholders: string[] = [];

    for (const item of items) {
      const slots: string[] = [];
      for (const c of cols) {
        // A value a row leaves out takes the column default, as it would in a single insert.
        if (item[c] === undefined) {
          slots.push("DEFAULT");
        } else {
          slots.push("?");
          vals.push(toSqlValue(item[c], this.meta.jsonFields.includes(c)));
        }
      }
      rowPlaceholders.push(`(${slots.join(", ")})`);
    }

    const ignore = args.skipDuplicates ? "IGNORE " : "";
    const res = await execute(
      `INSERT ${ignore}INTO ${escId(this.meta.table)} (${cols.map(escId).join(", ")}) VALUES ${rowPlaceholders.join(", ")}`,
      vals,
      this.conn,
    );
    return { count: res.affectedRows };
  }

  async update(args: Record<string, any>): Promise<any> {
    const existing = await this.findFirst({ where: args.where });
    if (!existing) throw new Error(`${this.modelName} record not found for update`);

    const data = args.data ?? {};
    const setParts: string[] = [];
    const params: unknown[] = [];

    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) continue;
      if (this.meta.fields.includes(k)) {
        if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)) {
          if ("increment" in v) {
            params.push((v as any).increment);
            setParts.push(`${escId(k)} = ${escId(k)} + ?`);
            continue;
          }
          if ("decrement" in v) {
            params.push((v as any).decrement);
            setParts.push(`${escId(k)} = ${escId(k)} - ?`);
            continue;
          }
        }
        params.push(toSqlValue(v, this.meta.jsonFields.includes(k)));
        setParts.push(`${escId(k)} = ?`);
      } else {
        const rel = this.meta.relations.find((r) => r.field === k);
        if (rel && rel.kind === "belongsTo" && rel.fk && v && typeof v === "object") {
          if ("connect" in v && (v as any).connect) {
            params.push((v as any).connect[rel.ref ?? "id"]);
            setParts.push(`${escId(rel.fk)} = ?`);
          } else if ("disconnect" in v && (v as any).disconnect) {
            params.push(null);
            setParts.push(`${escId(rel.fk)} = ?`);
          }
        }
      }
    }

    if (this.meta.fields.includes("updatedAt") && !("updatedAt" in data)) {
      params.push(new Date());
      setParts.push(`${escId("updatedAt")} = ?`);
    }

    if (setParts.length > 0) {
      const keySql = buildWhere(this.meta, pkWhere(this.meta, existing), params);
      await execute(
        `UPDATE ${escId(this.meta.table)} SET ${setParts.join(", ")} WHERE ${keySql}`,
        params,
        this.conn,
      );
    }

    // Re-read by key, following any key column this update changed.
    const keyAfter = pkWhere(this.meta, existing);
    for (const col of pkCols(this.meta)) {
      const v = data[col];
      if (v !== undefined && (v === null || typeof v !== "object" || v instanceof Date)) keyAfter[col] = v;
    }

    return this.findFirst({
      where: keyAfter,
      include: args.include,
      select: args.select,
    });
  }

  async updateMany(args: Record<string, any>): Promise<{ count: number }> {
    const data = args.data ?? {};
    const setParts: string[] = [];
    const params: unknown[] = [];

    for (const [k, v] of Object.entries(data)) {
      if (v === undefined || !this.meta.fields.includes(k)) continue;
      params.push(toSqlValue(v, this.meta.jsonFields.includes(k)));
      setParts.push(`${escId(k)} = ?`);
    }
    if (setParts.length === 0) return { count: 0 };

    const whereSql = buildWhere(this.meta, args.where, params);
    const res = await execute(
      `UPDATE ${escId(this.meta.table)} SET ${setParts.join(", ")} WHERE ${whereSql}`,
      params,
      this.conn,
    );
    return { count: res.affectedRows };
  }

  async upsert(args: Record<string, any>): Promise<any> {
    const existing = await this.findFirst({ where: args.where });
    if (existing) {
      return this.update({
        where: pkWhere(this.meta, existing),
        data: args.update,
        include: args.include,
        select: args.select,
      });
    }
    return this.create({
      data: args.create,
      include: args.include,
      select: args.select,
    });
  }

  async delete(args: Record<string, any>): Promise<any> {
    const existing = await this.findFirst({ where: args.where });
    if (!existing) throw new Error(`${this.modelName} record not found for delete`);
    const params: unknown[] = [];
    const keySql = buildWhere(this.meta, pkWhere(this.meta, existing), params);
    await execute(`DELETE FROM ${escId(this.meta.table)} WHERE ${keySql}`, params, this.conn);
    return existing;
  }

  async deleteMany(args: Record<string, any> = {}): Promise<{ count: number }> {
    const params: unknown[] = [];
    const whereSql = buildWhere(this.meta, args.where, params);
    const res = await execute(
      `DELETE FROM ${escId(this.meta.table)} WHERE ${whereSql}`,
      params,
      this.conn,
    );
    return { count: res.affectedRows };
  }
}

export interface MysqlClient extends TypedModels {}

export class MysqlClient {
  constructor(private readonly conn?: PoolConnection) {
    return new Proxy(this, {
      get(target, prop) {
        if (typeof prop === "string" && prop in target) {
          return (target as Record<string, unknown>)[prop];
        }
        if (typeof prop === "string" && MODEL_BY_ACCESSOR.has(prop)) {
          return new ModelDelegate(MODEL_BY_ACCESSOR.get(prop)!, target.conn);
        }
        return undefined;
      },
    }) as MysqlClient;
  }

  async $queryRawUnsafe<T = any>(sql: string, ...params: unknown[]): Promise<T> {
    return query<RowDataPacket[]>(sql, params, this.conn) as unknown as T;
  }

  async $executeRawUnsafe(sql: string, ...params: unknown[]): Promise<number> {
    const res: ResultSetHeader = await execute(sql, params, this.conn);
    return res.affectedRows;
  }

  async $queryRaw<T = any>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T> {
    const sql = strings.join("?");
    return query<RowDataPacket[]>(sql, values, this.conn) as unknown as T;
  }

  async $executeRaw(strings: TemplateStringsArray, ...values: unknown[]): Promise<number> {
    const sql = strings.join("?");
    const res = await execute(sql, values, this.conn);
    return res.affectedRows;
  }

  async $transaction<T>(arg: ((tx: MysqlClient) => Promise<T>) | Promise<any>[], _options?: unknown): Promise<T> {
    if (Array.isArray(arg)) {
      return withTransaction(async () => Promise.all(arg)) as unknown as T;
    }
    return withTransaction(async (conn) => {
      const txClient = new MysqlClient(conn);
      return arg(txClient);
    });
  }

  async $connect(): Promise<void> {
    await query("SELECT 1", [], this.conn);
  }

  async $disconnect(): Promise<void> {
    await getPool().end();
  }
}
