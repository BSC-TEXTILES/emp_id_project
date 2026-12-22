import { randomBytes } from "node:crypto";
import type { DbTypes } from "../../database/types";
import type { SessionUser } from "../auth";
import { writeAudit } from "../audit";
import { recordAuditEvent } from "../audit-trail/ledger";
import { db } from "../db";
import { createQrToken } from "../qr";
import { broadcast } from "../realtime";
import { employeeWhereFor, locationWhereFor } from "../scope";
import { sortByNaturalAsc } from "../sort";
import { buildBack, buildFront } from "./artwork";
import { getIdCardConfig } from "./config";
import { CARD_EMPLOYEE_INCLUDE, toCardData, type CardEmployeeRow } from "./data";
import { CURRENT_CARD_DESIGN_VERSION, LEGACY_CARD_DESIGN_VERSION, profileUrl } from "./tokens";

export const ID_CARD_LAST_MIGRATION_SETTING_KEY = "id_card_last_migration_batch";
export const ID_CARD_INITIAL_MIGRATION_DONE_KEY = "id_card_v2_initial_migration_done";

export type IdCardMigrationMode = "migrate_legacy_or_missing" | "force_rotate_all";

export type LocationMigrationSummary = {
  locationId: number | null;
  code: string;
  name: string;
  totalEmployees: number;
  migratedCount: number;
  legacyQrCount: number;
  missingQrCount: number;
  pendingCount: number;
};

export type IdCardMigrationStatus = {
  currentDesignVersion: string;
  totalEmployees: number;
  migratedCount: number;
  legacyQrCount: number;
  missingQrCount: number;
  pendingMigrationCount: number;
  revokedLegacyCount: number;
  duplicateActiveCount: number;
  isComplete: boolean;
  lastBatch: {
    batchId: string;
    executedAt: string;
    mode: IdCardMigrationMode;
    migratedCount: number;
    oldTokensRevokedCount: number;
    actorName: string;
  } | null;
  locations: LocationMigrationSummary[];
};

export type IdCardMigrationResult = {
  batchId: string;
  designVersion: string;
  mode: IdCardMigrationMode;
  executedAt: string;
  totalEmployees: number;
  migratedCount: number;
  rotatedOldQrCount: number;
  issuedNewQrCount: number;
  alreadyMigratedCount: number;
  oldTokensRevokedCount: number;
  verifiedCardsCount: number;
  errorCount: number;
  errors: Array<{ employeeId: number; employeeCode: string; error: string }>;
  sampleVerified: Array<{
    employeeId: number;
    employeeCode: string;
    fullName: string;
    locationCode: string | null;
    newQrUrl: string;
    cardSidesReady: boolean;
  }>;
  statusAfter: IdCardMigrationStatus;
};

type MigrationEmployeeRow = Omit<CardEmployeeRow, "qrTokens"> & {
  section: { id: number; name: string } | null;
  qrTokens: Array<{
    id: number;
    token: string;
    isActive: boolean;
    cardDesignVersion?: string | null;
  }>;
};

const STORE_PRIORITY: Record<string, number> = { BEL: 1, DAV: 2, SHI: 3 };

function sortLocations<T extends { code: string; name: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const pa = STORE_PRIORITY[a.code.toUpperCase()] ?? 99;
    const pb = STORE_PRIORITY[b.code.toUpperCase()] ?? 99;
    if (pa !== pb) return pa - pb;
    return a.name.localeCompare(b.name);
  });
}

async function readLastBatchSummary(): Promise<IdCardMigrationStatus["lastBatch"]> {
  try {
    const row = (await db.systemSetting.findUnique({
      where: { key: ID_CARD_LAST_MIGRATION_SETTING_KEY },
      select: { value: true },
    })) as { value: string | null } | null;
    if (!row?.value) return null;
    return JSON.parse(row.value) as IdCardMigrationStatus["lastBatch"];
  } catch {
    return null;
  }
}

export async function getIdCardMigrationStatus(
  user?: SessionUser,
  filters?: { locationId?: number | null; sectionId?: number | null },
): Promise<IdCardMigrationStatus> {
  const empBranches: Record<string, unknown>[] = [];
  if (user) empBranches.push(employeeWhereFor(user));
  if (filters?.locationId) empBranches.push({ locationId: filters.locationId });
  if (filters?.sectionId) empBranches.push({ sectionId: filters.sectionId });
  const empWhere = empBranches.length > 0 ? { AND: empBranches } : {};

  const locWhere = user ? locationWhereFor(user) : {};

  const [employeesRaw, locationsRaw, revokedLegacyCount, lastBatch] = await Promise.all([
    db.employee.findMany({
      where: empWhere,
      select: {
        id: true,
        locationId: true,
        qrTokens: {
          where: { isActive: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { id: true, isActive: true, cardDesignVersion: true },
        },
      },
    }) as Promise<
      Array<{
        id: number;
        locationId: number | null;
        qrTokens: Array<{ id: number; isActive: boolean; cardDesignVersion?: string | null }>;
      }>
    >,
    db.location.findMany({
      where: locWhere,
      select: { id: true, code: true, name: true },
    }) as Promise<Array<{ id: number; code: string; name: string }>>,
    db.employeeQrToken
      .count({
        where: {
          isActive: false,
          ...(user ? { employee: employeeWhereFor(user) } : {}),
        },
      })
      .catch(() => 0),
    readLastBatchSummary(),
  ]);

  const byLoc = new Map<string, LocationMigrationSummary>();
  for (const loc of sortLocations(locationsRaw)) {
    byLoc.set(String(loc.id), {
      locationId: loc.id,
      code: loc.code,
      name: loc.name,
      totalEmployees: 0,
      migratedCount: 0,
      legacyQrCount: 0,
      missingQrCount: 0,
      pendingCount: 0,
    });
  }

  let migratedCount = 0;
  let legacyQrCount = 0;
  let missingQrCount = 0;
  let duplicateActiveCount = 0;

  for (const emp of employeesRaw) {
    const key = emp.locationId != null ? String(emp.locationId) : "unassigned";
    let bucket = byLoc.get(key);
    if (!bucket) {
      bucket = {
        locationId: emp.locationId,
        code: emp.locationId ? `LOC-${emp.locationId}` : "UNASSIGNED",
        name: emp.locationId ? `Location #${emp.locationId}` : "Unassigned Store",
        totalEmployees: 0,
        migratedCount: 0,
        legacyQrCount: 0,
        missingQrCount: 0,
        pendingCount: 0,
      };
      byLoc.set(key, bucket);
    }

    bucket.totalEmployees++;
    if (emp.qrTokens.length > 1) {
      duplicateActiveCount++;
    }

    const active = emp.qrTokens[0];
    if (!active) {
      missingQrCount++;
      bucket.missingQrCount++;
      bucket.pendingCount++;
    } else if ((active.cardDesignVersion ?? LEGACY_CARD_DESIGN_VERSION) !== CURRENT_CARD_DESIGN_VERSION || emp.qrTokens.length > 1) {
      legacyQrCount++;
      bucket.legacyQrCount++;
      bucket.pendingCount++;
    } else {
      migratedCount++;
      bucket.migratedCount++;
    }
  }

  const totalEmployees = employeesRaw.length;
  const pendingMigrationCount = legacyQrCount + missingQrCount;

  return {
    currentDesignVersion: CURRENT_CARD_DESIGN_VERSION,
    totalEmployees,
    migratedCount,
    legacyQrCount,
    missingQrCount,
    pendingMigrationCount,
    revokedLegacyCount: Number(revokedLegacyCount ?? 0),
    duplicateActiveCount,
    isComplete: totalEmployees === 0 || (pendingMigrationCount === 0 && duplicateActiveCount === 0),
    lastBatch,
    locations: [...byLoc.values()].filter((l) => l.totalEmployees > 0 || ["BEL", "DAV", "SHI"].includes(l.code.toUpperCase())),
  };
}

/**
 * Migrates all existing employees to the approved BSC v2 ID card design and
 * fresh unified QR codes. Never drops or overwrites saved employee fields.
 */
export async function migrateExistingIdCardsAndQrCodes(options: {
  actor: { id: number | null; name: string; roleCode?: string; sessionId?: string | null } | null;
  scopeUser?: SessionUser;
  mode?: IdCardMigrationMode;
  locationId?: number | null;
  sectionId?: number | null;
  ip?: string | null;
  trigger?: string;
}): Promise<IdCardMigrationResult> {
  const mode: IdCardMigrationMode = options.mode ?? "migrate_legacy_or_missing";
  const batchId = `IDMIG-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomBytes(4).toString("hex").toUpperCase()}`;
  const executedAt = new Date().toISOString();

  const whereBranches: Record<string, unknown>[] = [];
  if (options.scopeUser) whereBranches.push(employeeWhereFor(options.scopeUser));
  if (options.locationId) whereBranches.push({ locationId: options.locationId });
  if (options.sectionId) whereBranches.push({ sectionId: options.sectionId });
  const where = whereBranches.length > 0 ? { AND: whereBranches } : {};

  const [employeesRaw, config] = await Promise.all([
    db.employee.findMany({
      where,
      orderBy: { employeeCode: "asc" },
      include: {
        ...CARD_EMPLOYEE_INCLUDE,
        qrTokens: {
          where: { isActive: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        },
      },
    }) as Promise<MigrationEmployeeRow[]>,
    getIdCardConfig(),
  ]);

  const employees = sortByNaturalAsc(employeesRaw, (e) => e.employeeCode);

  let migratedCount = 0;
  let rotatedOldQrCount = 0;
  let issuedNewQrCount = 0;
  let alreadyMigratedCount = 0;
  let oldTokensRevokedCount = 0;
  let verifiedCardsCount = 0;
  const errors: Array<{ employeeId: number; employeeCode: string; error: string }> = [];
  const sampleVerified: IdCardMigrationResult["sampleVerified"] = [];

  for (const emp of employees) {
    const activeTokens = emp.qrTokens ?? [];
    const primary = activeTokens[0] ?? null;
    const isAlreadyCurrentV2 =
      Boolean(primary) &&
      activeTokens.length === 1 &&
      (primary!.cardDesignVersion ?? LEGACY_CARD_DESIGN_VERSION) === CURRENT_CARD_DESIGN_VERSION;

    if (mode === "migrate_legacy_or_missing" && isAlreadyCurrentV2) {
      alreadyMigratedCount++;
      continue;
    }

    try {
      const hadOldQr = activeTokens.length > 0;
      const auditActor =
        options.actor?.id != null
          ? {
              id: options.actor.id,
              name: options.actor.name,
              roleCode: options.actor.roleCode ?? "SYSTEM",
              sessionId: options.actor.sessionId ?? null,
            }
          : null;
      const newToken = await db.$transaction(async (tx: DbTypes.TransactionClient) => {
        const created = (await createQrToken(emp.id, options.actor?.id ?? null, tx, {
          revokeReason: hadOldQr ? "MIGRATED_NEW_ID_CARD" : "REPLACED",
          migrationBatchId: batchId,
          cardDesignVersion: CURRENT_CARD_DESIGN_VERSION,
        })) as { id?: number; token: string };

        await tx.employeeActivityLog.create({
          data: {
            employeeId: emp.id,
            actorId: options.actor?.id ?? null,
            action: hadOldQr ? "ID_CARD_MIGRATED_QR_REPLACED" : "ID_CARD_MIGRATED_QR_ISSUED",
            details: hadOldQr
              ? `Migrated ID card to ${CURRENT_CARD_DESIGN_VERSION}; replaced ${activeTokens.length} old QR token(s) (batch ${batchId})`
              : `Migrated ID card to ${CURRENT_CARD_DESIGN_VERSION} and generated new QR token (batch ${batchId})`,
          },
        });

        await recordAuditEvent(
          {
            eventType: hadOldQr ? "QR_REPLACED" : "ID_CARD_REGENERATED",
            description: hadOldQr
              ? `Replaced old QR code and regenerated ID card (${CURRENT_CARD_DESIGN_VERSION}) for ${emp.employeeCode}`
              : `Generated unified QR code and ID card (${CURRENT_CARD_DESIGN_VERSION}) for ${emp.employeeCode}`,
            actor: auditActor,
            permission: "qr.manage",
            employeeId: emp.id,
            employeeCode: emp.employeeCode,
            employeeName: emp.fullName,
            locationId: emp.locationId,
            entity: "employee_qr_token",
            entityId: created.id ?? emp.id,
            previousData: hadOldQr
              ? {
                  activeTokenIds: activeTokens.map((t) => t.id),
                  cardDesignVersion: primary?.cardDesignVersion ?? LEGACY_CARD_DESIGN_VERSION,
                }
              : null,
            updatedData: {
              newTokenId: created.id ?? null,
              cardDesignVersion: CURRENT_CARD_DESIGN_VERSION,
              migrationBatchId: batchId,
            },
            ip: options.ip ?? null,
          },
          { tx },
        );

        return created;
      });

      // Validate that the new ID card artwork renders cleanly with the new unified QR URL
      const cardData = toCardData(
        { ...emp, qrTokens: [{ token: newToken.token }] },
        config,
        Boolean(emp.photoPath),
      );
      const frontOps = buildFront(cardData);
      const backOps = buildBack(cardData);
      const hasQr = backOps.some((op) => op.t === "qr") && !backOps.some((op) => op.t === "qrPlaceholder");
      const cardSidesReady = frontOps.length > 0 && backOps.length > 0 && hasQr;
      if (!cardSidesReady) {
        throw new Error(`Card verification failed for ${emp.employeeCode}: QR was not embedded in card artwork`);
      }

      verifiedCardsCount++;
      migratedCount++;
      if (hadOldQr) {
        rotatedOldQrCount++;
        oldTokensRevokedCount += activeTokens.length;
      } else {
        issuedNewQrCount++;
      }

      if (sampleVerified.length < 10) {
        sampleVerified.push({
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          locationCode: emp.location?.code ?? null,
          newQrUrl: profileUrl(newToken.token),
          cardSidesReady,
        });
      }
    } catch (error) {
      errors.push({
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        error: error instanceof Error ? error.message : "Migration error",
      });
    }
  }

  const batchSummary = {
    batchId,
    executedAt,
    mode,
    migratedCount,
    oldTokensRevokedCount,
    actorName: options.actor?.name ?? "System Migration",
  };

  // Persist completion markers only for full unscoped or successful migrations
  if (errors.length === 0 && !options.locationId && !options.sectionId && !options.scopeUser) {
    await db.systemSetting
      .upsert({
        where: { key: ID_CARD_INITIAL_MIGRATION_DONE_KEY },
        update: { value: "true" },
        create: { key: ID_CARD_INITIAL_MIGRATION_DONE_KEY, value: "true", group: "id_card", dataType: "string" },
      })
      .catch(() => undefined);
  }

  await db.systemSetting
    .upsert({
      where: { key: ID_CARD_LAST_MIGRATION_SETTING_KEY },
      update: { value: JSON.stringify(batchSummary) },
      create: {
        key: ID_CARD_LAST_MIGRATION_SETTING_KEY,
        value: JSON.stringify(batchSummary),
        group: "id_card",
        dataType: "json",
      },
    })
    .catch(() => undefined);

  await writeAudit({
    actorId: options.actor?.id ?? null,
    actorName: options.actor?.name ?? "System Migration",
    actorRole: options.actor?.roleCode ?? "SYSTEM",
    action: "ID_CARD_BULK_MIGRATION",
    entity: "employee_qr_token",
    entityId: batchId,
    permission: "qr.manage",
    details: `${options.trigger ?? "MANUAL"} migration (${mode}) to ${CURRENT_CARD_DESIGN_VERSION}: ${migratedCount} migrated (${rotatedOldQrCount} old QRs replaced, ${issuedNewQrCount} new QRs issued), ${oldTokensRevokedCount} old token(s) deactivated, ${alreadyMigratedCount} already up to date, ${errors.length} error(s)`,
    ip: options.ip ?? null,
  }).catch(() => undefined);

  await recordAuditEvent({
    eventType: "ID_CARD_MIGRATION_COMPLETED",
    description: `Completed ID card & QR migration batch ${batchId}: ${migratedCount} employee(s) updated, ${oldTokensRevokedCount} old QR token(s) deactivated`,
    actor:
      options.actor?.id != null
        ? {
            id: options.actor.id,
            name: options.actor.name,
            roleCode: options.actor.roleCode ?? "SYSTEM",
            sessionId: options.actor.sessionId ?? null,
          }
        : null,
    permission: "qr.manage",
    entity: "id_card_migration",
    entityId: batchId,
    updatedData: batchSummary,
    ip: options.ip ?? null,
  }).catch(() => undefined);

  broadcast("METRICS_UPDATED", {});

  const statusAfter = await getIdCardMigrationStatus(options.scopeUser, {
    locationId: options.locationId ?? null,
    sectionId: options.sectionId ?? null,
  });

  return {
    batchId,
    designVersion: CURRENT_CARD_DESIGN_VERSION,
    mode,
    executedAt,
    totalEmployees: employees.length,
    migratedCount,
    rotatedOldQrCount,
    issuedNewQrCount,
    alreadyMigratedCount,
    oldTokensRevokedCount,
    verifiedCardsCount,
    errorCount: errors.length,
    errors,
    sampleVerified,
    statusAfter,
  };
}
