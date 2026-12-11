import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { handler, requireApiUser, json, HttpError, clientIp } from "../../lib/http";
import { encryptSecret } from "../../lib/crypto";
import { writeAudit } from "../../lib/audit";
import {
  parseSpreadsheetId,
  runGoogleSheetSync,
} from "../../lib/salary-docs/google-sheets";

function canManageSheets(user: { roleCode: string; permissions: string[] }) {
  return (
    user.roleCode === "SUPER_ADMIN" ||
    user.permissions.includes("salary_docs.sync") ||
    user.permissions.includes("settings.manage")
  );
}

export const GET = handler(async () => {
  const user = await requireApiUser();
  if (
    user.roleCode !== "SUPER_ADMIN" &&
    !user.permissions.includes("salary_docs.view") &&
    !user.permissions.includes("salary_docs.sync")
  ) {
    throw new HttpError(403, "Forbidden");
  }

  const [configs, logs] = await Promise.all([
    db.salarySheetConfig.findMany({
      orderBy: { updatedAt: "desc" },
      take: 10,
    }),
    db.salarySyncLog.findMany({
      orderBy: { startedAt: "desc" },
      take: 20,
    }),
  ]);

  return json({
    configs: configs.map((c) => ({
      id: c.id,
      name: c.name,
      spreadsheetId: c.spreadsheetId,
      spreadsheetUrl: c.spreadsheetUrl,
      sheetName: c.sheetName,
      authMode: c.authMode,
      serviceAccountEmail: c.serviceAccountEmail,
      hasCredentials: Boolean(c.encryptedCredentials || c.encryptedApiKey),
      syncDirection: c.syncDirection,
      syncSchedule: c.syncSchedule,
      autoSyncEnabled: c.autoSyncEnabled,
      lastSyncAt: c.lastSyncAt,
      lastSyncStatus: c.lastSyncStatus,
      lastSyncMessage: c.lastSyncMessage,
      isActive: c.isActive,
      updatedAt: c.updatedAt,
    })),
    logs,
  });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!canManageSheets(user)) throw new HttpError(403, "Forbidden");

  const body = (await req.json()) as Record<string, unknown>;
  const action = String(body.action ?? "save_config");

  if (action === "sync" || action === "retry") {
    const configId = Number(body.configId);
    if (!Number.isInteger(configId) || configId < 1) {
      throw new HttpError(422, "Valid configId is required to sync");
    }
    const direction = body.direction
      ? (String(body.direction) as "SHEET_TO_HRMS" | "HRMS_TO_SHEET" | "TWO_WAY")
      : undefined;
    const forceOverwrite = body.forceOverwrite === true;
    const result = await runGoogleSheetSync({
      configId,
      direction,
      triggerType: "MANUAL",
      user,
      forceOverwrite,
    });
    return json(result);
  }

  // Save or update Google Sheet configuration
  const spreadsheetInput = String(body.spreadsheetUrl || body.spreadsheetId || "").trim();
  const spreadsheetId = parseSpreadsheetId(spreadsheetInput);
  const name = String(body.name ?? "BSC Textiles Salary Sheet").trim().slice(0, 160);
  const sheetName = String(body.sheetName ?? "Sheet1").trim().slice(0, 120) || "Sheet1";
  const authMode = String(body.authMode ?? "SERVICE_ACCOUNT").toUpperCase() === "API_KEY" ? "API_KEY" : "SERVICE_ACCOUNT";
  const syncDirectionRaw = String(body.syncDirection ?? "SHEET_TO_HRMS").toUpperCase();
  const syncDirection = ["SHEET_TO_HRMS", "HRMS_TO_SHEET", "TWO_WAY"].includes(syncDirectionRaw)
    ? syncDirectionRaw
    : "SHEET_TO_HRMS";
  const syncScheduleRaw = String(body.syncSchedule ?? "MANUAL").toUpperCase();
  const syncSchedule = ["MANUAL", "HOURLY", "DAILY"].includes(syncScheduleRaw) ? syncScheduleRaw : "MANUAL";
  const autoSyncEnabled = Boolean(body.autoSyncEnabled);

  let serviceAccountEmail = body.serviceAccountEmail ? String(body.serviceAccountEmail).trim() : null;
  let encryptedCredentials: string | undefined;
  let encryptedApiKey: string | undefined;

  if (typeof body.serviceAccountJson === "string" && body.serviceAccountJson.trim()) {
    let parsed: { client_email?: string; private_key?: string; token_uri?: string };
    try {
      parsed = JSON.parse(body.serviceAccountJson);
    } catch {
      throw new HttpError(422, "Service Account JSON is not valid JSON");
    }
    if (!parsed.client_email || !parsed.private_key) {
      throw new HttpError(422, "Service Account JSON must include client_email and private_key");
    }
    if (
      parsed.token_uri &&
      parsed.token_uri !== "https://oauth2.googleapis.com/token" &&
      parsed.token_uri !== "https://accounts.google.com/o/oauth2/token"
    ) {
      throw new HttpError(422, "Service Account token_uri must be a valid Google OAuth2 endpoint");
    }
    serviceAccountEmail = parsed.client_email;
    encryptedCredentials = encryptSecret(body.serviceAccountJson.trim());
  }

  if (typeof body.apiKey === "string" && body.apiKey.trim()) {
    encryptedApiKey = encryptSecret(body.apiKey.trim());
  }

  const existingId = body.id ? Number(body.id) : null;
  const saved = existingId
    ? await db.salarySheetConfig.update({
        where: { id: existingId },
        data: {
          name,
          spreadsheetId,
          spreadsheetUrl: spreadsheetInput.startsWith("http") ? spreadsheetInput : `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
          sheetName,
          authMode,
          ...(serviceAccountEmail ? { serviceAccountEmail } : {}),
          ...(encryptedCredentials ? { encryptedCredentials } : {}),
          ...(encryptedApiKey ? { encryptedApiKey } : {}),
          syncDirection,
          syncSchedule,
          autoSyncEnabled,
          isActive: true,
        },
      })
    : await db.salarySheetConfig.create({
        data: {
          name,
          spreadsheetId,
          spreadsheetUrl: spreadsheetInput.startsWith("http") ? spreadsheetInput : `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
          sheetName,
          authMode,
          serviceAccountEmail,
          encryptedCredentials: encryptedCredentials ?? null,
          encryptedApiKey: encryptedApiKey ?? null,
          syncDirection,
          syncSchedule,
          autoSyncEnabled,
          isActive: true,
          createdById: user.id,
        },
      });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: "SALARY_SHEET_CONFIG_SAVED",
    entity: "salary_sheet_config",
    entityId: String(saved.id),
    details: `Configured Google Sheet '${name}' (${spreadsheetId} / ${sheetName})`,
    ip: clientIp(req),
  });

  return json({
    config: {
      id: saved.id,
      name: saved.name,
      spreadsheetId: saved.spreadsheetId,
      spreadsheetUrl: saved.spreadsheetUrl,
      sheetName: saved.sheetName,
      authMode: saved.authMode,
      serviceAccountEmail: saved.serviceAccountEmail,
      hasCredentials: Boolean(saved.encryptedCredentials || saved.encryptedApiKey),
      syncDirection: saved.syncDirection,
      syncSchedule: saved.syncSchedule,
      autoSyncEnabled: saved.autoSyncEnabled,
      lastSyncAt: saved.lastSyncAt,
      lastSyncStatus: saved.lastSyncStatus,
      lastSyncMessage: saved.lastSyncMessage,
    },
  });
});
