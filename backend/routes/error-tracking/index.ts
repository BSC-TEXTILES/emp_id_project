import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { handler, requireApiUser, json, HttpError, clientIp } from "../../lib/http";
import { writeAudit } from "../../lib/audit";
import { recordError } from "../../lib/error-tracker";
import { broadcast } from "../../lib/realtime";

function canViewErrors(user: { roleCode: string; permissions: string[] }) {
  return (
    user.roleCode === "SUPER_ADMIN" ||
    user.roleCode === "HR_ADMIN" ||
    user.permissions.includes("error_tracking.view") ||
    user.permissions.includes("audit.view")
  );
}

function canManageErrors(user: { roleCode: string; permissions: string[] }) {
  return (
    user.roleCode === "SUPER_ADMIN" ||
    user.roleCode === "HR_ADMIN" ||
    user.permissions.includes("error_tracking.manage")
  );
}

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!canViewErrors(user)) throw new HttpError(403, "Forbidden");

  const sp = req.nextUrl.searchParams;
  const q = sp.get("q")?.trim() ?? "";
  const severity = sp.get("severity")?.trim().toUpperCase() ?? "";
  const category = sp.get("category")?.trim().toUpperCase() ?? "";
  const moduleName = sp.get("module")?.trim() ?? "";
  const status = sp.get("status")?.trim().toUpperCase() ?? "";
  const from = sp.get("from")?.trim() ?? "";
  const to = sp.get("to")?.trim() ?? "";
  const detailId = sp.get("id") ? Number(sp.get("id")) : null;

  if (detailId && Number.isInteger(detailId)) {
    const item = await db.systemError.findUnique({
      where: { id: detailId },
      include: { events: { orderBy: { createdAt: "desc" }, take: 50 } },
    });
    if (!item) throw new HttpError(404, "Error record not found");
    return json({ error: item });
  }

  const [allErrors, perfMetrics, admins] = await Promise.all([
    db.systemError.findMany({
      orderBy: { lastOccurrenceAt: "desc" },
      take: 500,
    }),
    db.performanceMetric.findMany({
      orderBy: { recordedAt: "desc" },
      take: 250,
    }),
    db.user.findMany({
      where: { status: "ACTIVE", role: { code: { in: ["SUPER_ADMIN", "HR_ADMIN"] } } },
      select: { id: true, name: true, email: true },
    }),
  ]);

  const filtered = allErrors.filter((e) => {
    if (severity && severity !== "ALL" && e.severity !== severity) return false;
    if (category && category !== "ALL" && e.category !== category) return false;
    if (moduleName && moduleName !== "ALL" && e.moduleName !== moduleName) return false;
    if (status && status !== "ALL" && e.status !== status) return false;
    if (from && new Date(e.lastOccurrenceAt) < new Date(from)) return false;
    if (to && new Date(e.lastOccurrenceAt) > new Date(`${to}T23:59:59.999Z`)) return false;
    if (q) {
      const hay = `${e.errorCode} ${e.title} ${e.message} ${e.moduleName} ${e.routePath ?? ""} ${e.apiEndpoint ?? ""}`.toLowerCase();
      if (!hay.includes(q.toLowerCase())) return false;
    }
    return true;
  });

  const resolvedStatuses = new Set(["FIXED", "VERIFIED", "CLOSED"]);
  const byModuleMap = new Map<string, number>();
  const byLocationMap = new Map<string, number>();
  const byDateMap = new Map<string, number>();

  for (const e of allErrors) {
    byModuleMap.set(e.moduleName, (byModuleMap.get(e.moduleName) ?? 0) + 1);
    const loc = e.locationName || "Global / HQ";
    byLocationMap.set(loc, (byLocationMap.get(loc) ?? 0) + 1);
    const day = new Date(e.lastOccurrenceAt).toISOString().slice(0, 10);
    byDateMap.set(day, (byDateMap.get(day) ?? 0) + e.occurrences);
  }

  const perfByModule = new Map<string, { count: number; totalMs: number; maxMs: number }>();
  for (const m of perfMetrics) {
    const prev = perfByModule.get(m.moduleName) ?? { count: 0, totalMs: 0, maxMs: 0 };
    perfByModule.set(m.moduleName, {
      count: prev.count + 1,
      totalMs: prev.totalMs + m.durationMs,
      maxMs: Math.max(prev.maxMs, m.durationMs),
    });
  }

  return json({
    summary: {
      total: allErrors.length,
      critical: allErrors.filter((e) => e.severity === "CRITICAL").length,
      high: allErrors.filter((e) => e.severity === "HIGH").length,
      medium: allErrors.filter((e) => e.severity === "MEDIUM").length,
      low: allErrors.filter((e) => e.severity === "LOW").length,
      resolved: allErrors.filter((e) => resolvedStatuses.has(e.status)).length,
      pending: allErrors.filter((e) => !resolvedStatuses.has(e.status)).length,
      repeated: allErrors.filter((e) => e.occurrences > 1).length,
    },
    byModule: [...byModuleMap.entries()].map(([moduleName, count]) => ({ moduleName, count })).sort((a, b) => b.count - a.count),
    byLocation: [...byLocationMap.entries()].map(([locationName, count]) => ({ locationName, count })).sort((a, b) => b.count - a.count),
    byDate: [...byDateMap.entries()].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date)).slice(-14),
    performance: [...perfByModule.entries()]
      .map(([moduleName, stat]) => ({
        moduleName,
        samples: stat.count,
        avgMs: Math.round(stat.totalMs / stat.count),
        maxMs: stat.maxMs,
      }))
      .sort((a, b) => b.avgMs - a.avgMs),
    errors: filtered,
    assignees: admins,
  });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!canManageErrors(user)) throw new HttpError(403, "Forbidden");

  const body = (await req.json()) as Record<string, unknown>;
  if (body.action === "generate_test") {
    const recorded = await recordError({
      title: "Controlled Monitoring Test Error",
      message: "Simulated diagnostic error to verify automatic detection, deduplication, and alerting.",
      category: "API",
      severity: "MEDIUM",
      moduleName: "error-tracking",
      apiEndpoint: "/api/error-tracking",
      routePath: "/dashboard/error-tracking",
      userId: user.id,
      locationId: user.locationId,
      browserInfo: req.headers.get("user-agent") ?? "Test Runner",
    });
    return json({ ok: true, recorded }, { status: 201 });
  }

  throw new HttpError(400, "Unsupported action");
});

export const PATCH = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!canManageErrors(user)) throw new HttpError(403, "Forbidden");

  const body = (await req.json()) as Record<string, unknown>;
  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(422, "Valid error id is required");

  const existing = await db.systemError.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Error record not found");

  const validStatuses = ["NEW", "INVESTIGATING", "IN_PROGRESS", "FIXED", "VERIFIED", "CLOSED", "REOPENED"];
  const nextStatus = body.status ? String(body.status).toUpperCase() : existing.status;
  if (!validStatuses.includes(nextStatus)) throw new HttpError(422, "Invalid error status");

  const validSeverities = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
  const nextSeverity = body.severity ? String(body.severity).toUpperCase() : existing.severity;
  if (!validSeverities.includes(nextSeverity)) throw new HttpError(422, "Invalid severity");

  let assignedToName = existing.assignedToName;
  let assignedToId = existing.assignedToId;
  if (body.assignedToId !== undefined) {
    assignedToId = body.assignedToId ? Number(body.assignedToId) : null;
    if (assignedToId) {
      const assignee = await db.user.findUnique({ where: { id: assignedToId }, select: { name: true } });
      assignedToName = assignee?.name ?? null;
    } else {
      assignedToName = null;
    }
  }

  const updated = await db.systemError.update({
    where: { id },
    data: {
      status: nextStatus,
      severity: nextSeverity,
      assignedToId,
      assignedToName,
      investigationNotes:
        body.investigationNotes !== undefined ? String(body.investigationNotes ?? "").trim() || null : existing.investigationNotes,
      resolutionDetails:
        body.resolutionDetails !== undefined ? String(body.resolutionDetails ?? "").trim() || null : existing.resolutionDetails,
      resolvedAt: nextStatus === "FIXED" ? new Date() : existing.resolvedAt,
      verifiedAt: nextStatus === "VERIFIED" ? new Date() : existing.verifiedAt,
    },
  });

  await db.systemErrorEvent.create({
    data: {
      errorId: id,
      actorId: user.id,
      actorName: user.name,
      action: nextStatus !== existing.status ? "STATUS_CHANGED" : "UPDATED",
      fromStatus: existing.status,
      toStatus: nextStatus,
      note: String(body.note ?? body.resolutionDetails ?? body.investigationNotes ?? `Updated by ${user.name}`).slice(0, 500),
    },
  });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: "ERROR_RECORD_UPDATED",
    entity: "system_error",
    entityId: String(id),
    details: `${existing.errorCode}: ${existing.status} -> ${nextStatus} (${nextSeverity})`,
    ip: clientIp(req),
  });
  broadcast("ERROR_TRACKED", { id, errorCode: existing.errorCode, status: nextStatus });

  return json({ error: updated });
});
