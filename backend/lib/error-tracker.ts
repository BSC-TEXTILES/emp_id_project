import crypto from "node:crypto";
import { db } from "./db";
import { notifyRoles, HR_ROLES } from "./audit";
import { broadcast } from "./realtime";

export type ErrorCategory =
  | "FRONTEND"
  | "REACT"
  | "API"
  | "DATABASE"
  | "AUTH"
  | "UPLOAD"
  | "SYNC"
  | "IMAGE"
  | "VALIDATION"
  | "PERFORMANCE"
  | "OTHER";

export type ErrorSeverity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

export type RecordErrorInput = {
  title?: string;
  message: string;
  description?: string;
  category?: ErrorCategory;
  severity?: ErrorSeverity;
  moduleName?: string;
  routePath?: string;
  apiEndpoint?: string;
  fileName?: string;
  lineNumber?: number;
  userId?: number | null;
  locationId?: number | null;
  locationName?: string | null;
  browserInfo?: string;
  correlationId?: string;
  stackTrace?: string;
};

/** Strips passwords, tokens, cookies, and sensitive PII from error strings/stacks. */
export function sanitizeErrorText(raw: string | undefined | null): string {
  if (!raw) return "";
  return String(raw)
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/mysql:\/\/[^:\s]+:[^@\s]+@/gi, "mysql://[REDACTED]:[REDACTED]@")
    .replace(/\b(bsc_session|bsc_access_token|bsc_refresh_token)=[^\s;]+/gi, "$1=[REDACTED]")
    .replace(/(password|passwd|secret|token|jwt|apiKey|private_key|cookie|authorization)["'\s:=]+[^\s,;}"']+/gi, "$1=[REDACTED]")
    .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, "[AADHAAR_REDACTED]")
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, "[PAN_REDACTED]")
    .slice(0, 4000);
}

function inferModule(endpointOrRoute?: string): string {
  const s = (endpointOrRoute ?? "").toLowerCase();
  if (s.includes("salary")) return "salary-documentation";
  if (s.includes("loan")) return "loans";
  if (s.includes("employee")) return "employees";
  if (s.includes("registr")) return "registrations";
  if (s.includes("document")) return "documents";
  if (s.includes("auth") || s.includes("login")) return "auth";
  if (s.includes("export")) return "exports";
  if (s.includes("bank") || s.includes("pf-esi")) return "statutory-bank";
  if (s.includes("qr") || s.includes("scan")) return "qr-cards";
  if (s.includes("master") || s.includes("setting")) return "settings";
  return "general";
}

function inferSeverityAndCategory(input: RecordErrorInput): {
  category: ErrorCategory;
  severity: ErrorSeverity;
  moduleName: string;
  aiSuggestion: string;
} {
  const msg = (input.message || "").toLowerCase();
  const moduleName = input.moduleName || inferModule(input.apiEndpoint || input.routePath);

  let category: ErrorCategory = input.category ?? "API";
  if (!input.category) {
    if (msg.includes("econn") || msg.includes("mysql") || msg.includes("sql") || msg.includes("database")) {
      category = "DATABASE";
    } else if (msg.includes("401") || msg.includes("auth") || msg.includes("jwt") || msg.includes("session")) {
      category = "AUTH";
    } else if (msg.includes("upload") || msg.includes("multipart") || msg.includes("file")) {
      category = "UPLOAD";
    } else if (msg.includes("sync") || msg.includes("sheet")) {
      category = "SYNC";
    } else if (msg.includes("image") || msg.includes("img")) {
      category = "IMAGE";
    } else if (msg.includes("react") || msg.includes("hydration")) {
      category = "REACT";
    }
  }

  let severity: ErrorSeverity = input.severity ?? "MEDIUM";
  if (!input.severity) {
    if (
      category === "DATABASE" ||
      msg.includes("fatal") ||
      msg.includes("out of memory") ||
      msg.includes("crash") ||
      msg.includes("unhandled")
    ) {
      severity = "CRITICAL";
    } else if (category === "AUTH" || category === "SYNC" || category === "API") {
      severity = "HIGH";
    } else if (category === "IMAGE" || category === "PERFORMANCE") {
      severity = "LOW";
    }
  }

  const aiSuggestion = [
    `Possible Cause: ${category} error in module '${moduleName}' (${input.message.slice(0, 140)}).`,
    `Affected Functionality: ${input.apiEndpoint || input.routePath || moduleName}.`,
    `Investigation Steps: 1) Check correlation ID ${input.correlationId ?? "N/A"} and stack trace; 2) Verify MySQL connectivity/schema and permissions; 3) Reproduce on ${input.routePath || input.apiEndpoint || "target route"}.`,
    `Verification: Confirm status 200 and zero console/server errors, then mark as Verified.`,
  ].join("\n");

  return { category, severity, moduleName, aiSuggestion };
}

export async function recordError(input: RecordErrorInput): Promise<{ id: number; errorCode: string; occurrences: number } | null> {
  try {
    const cleanMsg = sanitizeErrorText(input.message || "Unknown error");
    const cleanStack = sanitizeErrorText(input.stackTrace);
    const { category, severity, moduleName, aiSuggestion } = inferSeverityAndCategory({ ...input, message: cleanMsg });

    const normalizedMsg = cleanMsg.replace(/\d+/g, "#").slice(0, 180);
    const fingerprint = crypto
      .createHash("sha256")
      .update(`${category}|${moduleName}|${input.apiEndpoint || input.routePath || ""}|${normalizedMsg}`)
      .digest("hex");

    const existing = await db.systemError.findUnique({ where: { fingerprint } });
    if (existing) {
      const nextOccurrences = (existing.occurrences ?? 1) + 1;
      const shouldReopen = ["FIXED", "VERIFIED", "CLOSED"].includes(existing.status);
      const nextStatus = shouldReopen ? "REOPENED" : existing.status;

      const updated = await db.systemError.update({
        where: { id: existing.id },
        data: {
          occurrences: nextOccurrences,
          lastOccurrenceAt: new Date(),
          status: nextStatus,
          ...(cleanStack ? { stackTrace: cleanStack } : {}),
          ...(input.correlationId ? { correlationId: input.correlationId } : {}),
        },
      });

      if (shouldReopen) {
        await db.systemErrorEvent.create({
          data: {
            errorId: existing.id,
            actorName: "System Monitor",
            action: "AUTO_REOPENED",
            fromStatus: existing.status,
            toStatus: "REOPENED",
            note: `Error recurred (occurrence #${nextOccurrences})`,
          },
        });
      }

      // Rate-limited alert for repeated critical errors (5th, 10th, 25th, 50th...)
      if (severity === "CRITICAL" && [5, 10, 25, 50, 100].includes(nextOccurrences)) {
        await notifyRoles(HR_ROLES, {
          type: "ERROR_ALERT",
          title: `Repeated Critical Error (${nextOccurrences}x): ${existing.errorCode}`,
          message: `${existing.title} in ${moduleName}`,
          link: "/dashboard/error-tracking",
        }).catch(() => undefined);
      }

      broadcast("ERROR_TRACKED", { id: updated.id, errorCode: updated.errorCode, severity });
      return { id: updated.id, errorCode: updated.errorCode, occurrences: nextOccurrences };
    }

    const errorCode = `ERR-${Date.now().toString(36).toUpperCase().slice(-5)}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
    const title = sanitizeErrorText(input.title || `${category}: ${cleanMsg}`).slice(0, 220);

    const created = await db.systemError.create({
      data: {
        errorCode,
        fingerprint,
        title,
        description: sanitizeErrorText(input.description),
        message: cleanMsg,
        category,
        severity,
        moduleName,
        routePath: input.routePath?.slice(0, 255) ?? null,
        apiEndpoint: input.apiEndpoint?.slice(0, 255) ?? null,
        fileName: input.fileName?.slice(0, 255) ?? null,
        lineNumber: input.lineNumber ?? null,
        userId: input.userId ?? null,
        locationId: input.locationId ?? null,
        locationName: input.locationName ?? null,
        browserInfo: input.browserInfo?.slice(0, 255) ?? null,
        correlationId: input.correlationId?.slice(0, 80) ?? null,
        stackTrace: cleanStack || null,
        occurrences: 1,
        affectedUsersCount: 1,
        status: "NEW",
        aiSuggestion,
      },
    });

    await db.systemErrorEvent.create({
      data: {
        errorId: created.id,
        actorName: "System Monitor",
        action: "DETECTED",
        toStatus: "NEW",
        note: `Automatically detected (${severity} / ${category})`,
      },
    });

    if (severity === "CRITICAL" || category === "DATABASE" || category === "SYNC") {
      await notifyRoles(["SUPER_ADMIN", "HR_ADMIN"], {
        type: "ERROR_ALERT",
        title: `${severity} Error Detected: ${errorCode}`,
        message: `${title} (${moduleName})`,
        link: "/dashboard/error-tracking",
      }).catch(() => undefined);
    }

    broadcast("ERROR_TRACKED", { id: created.id, errorCode: created.errorCode, severity });
    return { id: created.id, errorCode: created.errorCode, occurrences: 1 };
  } catch {
    // Never let error tracking crash the main application flow
    return null;
  }
}

export async function recordPerformanceMetric(input: {
  metricType: "API" | "DB_QUERY" | "PAGE_LOAD" | "IMAGE_LOAD";
  moduleName: string;
  routeOrEndpoint: string;
  durationMs: number;
  statusCode?: number;
  locationId?: number | null;
}) {
  try {
    await db.performanceMetric.create({
      data: {
        metricType: input.metricType,
        moduleName: input.moduleName.slice(0, 80),
        routeOrEndpoint: input.routeOrEndpoint.slice(0, 255),
        durationMs: Math.max(0, Math.round(input.durationMs)),
        statusCode: input.statusCode ?? null,
        locationId: input.locationId ?? null,
      },
    });
  } catch {
    // Non-blocking telemetry
  }
}
