import type { NextRequest } from "next/server";
import { getAuditContext, newTransactionId, runWithAuditContext, type AuditRequestContext } from "./context";
import { recordAuditEvent } from "./ledger";
import { can, getSessionUser } from "../auth";

type RouteFn = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

export type DownloadDescription = {
  /** EXPORT: report/file exports. ID_CARD: a single employee's card. */
  kind: "EXPORT" | "ID_CARD";
  reportName: string;
  format: string;
  employeeId?: number | null;
  employeeIds?: number[] | null;
  filters?: Record<string, unknown>;
  /** Permission the route requires (recorded with the event). */
  permission?: string;
  /** Event recorded on delivery instead of the default (e.g. an inline card opened in a tab is a preview). */
  deliveredEventType?: string;
  /** Not a file download (e.g. JSON for the screen): pass through untracked. */
  skip?: boolean;
};

function fileNameOf(res: Response): string | null {
  const cd = res.headers.get("content-disposition") ?? "";
  const m = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  return m ? decodeURIComponent(m[1]).slice(0, 255) : null;
}

/** Query parameters worth keeping as the export's filters (no secrets travel in query strings here). */
export function filtersFromQuery(req: NextRequest, skip: string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  req.nextUrl.searchParams.forEach((value, key) => {
    if (key === "atx" || skip.includes(key)) return;
    out[key] = value.slice(0, 300);
  });
  return out;
}

/**
 * Wraps a download route so the audit ledger receives separate events for each
 * phase the server can observe:
 *
 *   INITIATED  - the request arrived and was authorised to run
 *   GENERATED  - the file was produced (name, size, record count)
 *   DELIVERED  - the last byte was handed to the network (the server cannot see
 *                whether the browser saved the file; that is not claimed)
 *   FAILED     - generation failed, or the client aborted the transfer
 *
 * Wrap the route body with this inside handler(), so the request's audit
 * context (transaction ID, user, IP) applies.
 */
export function trackDownload(fn: RouteFn, describe: (req: NextRequest) => DownloadDescription): RouteFn {
  return async (req, routeCtx) => {
    const d = describe(req);
    if (d.skip) return fn(req, routeCtx);
    const ctx = getAuditContext();
    const exportTx = ctx?.transactionId ?? newTransactionId("EXP");
    const base = {
      employeeId: d.employeeId ?? null,
      permission: d.permission ?? null,
      entity: d.kind === "ID_CARD" ? "id_card" : "export",
      entityId: d.reportName,
    };
    const exportDetails = (phase: "INITIATED" | "GENERATED" | "DELIVERED" | "FAILED", extra: Record<string, unknown> = {}) =>
      d.kind === "EXPORT"
        ? {
            export: {
              exportTransactionId: exportTx,
              phase,
              reportName: d.reportName,
              format: d.format,
              selectedEmployeeIds: d.employeeIds ?? null,
              filters: d.filters ?? null,
              ...extra,
            },
          }
        : {};

    // Unauthenticated or unauthorised requests are not exports: the route rejects
    // them and handler() records the denial.
    const user = await getSessionUser();
    if (!user || (d.permission && !can(user, d.permission))) return fn(req, routeCtx);

    if (d.kind === "EXPORT") {
      await recordAuditEvent({
        ...base,
        eventType: "EXPORT_INITIATED",
        description: `Export requested: ${d.reportName} (${d.format})`,
        ...exportDetails("INITIATED"),
      });
    }

    let res: Response;
    try {
      res = await fn(req, routeCtx);
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (status === 401 || status === 403 || status === 404) throw error;
      const message = error instanceof Error ? error.message : String(error);
      await recordAuditEvent({
        ...base,
        eventType: d.kind === "ID_CARD" ? "ID_CARD_GENERATION_FAILED" : "EXPORT_FAILED",
        result: "FAILED",
        description: `${d.kind === "ID_CARD" ? "ID card" : "Export"} generation failed: ${message}`.slice(0, 500),
        ...exportDetails("FAILED"),
      });
      throw error;
    }

    if (res.status >= 400 || !res.body) {
      if (res.status >= 400 && ![401, 403, 404].includes(res.status)) {
        await recordAuditEvent({
          ...base,
          eventType: d.kind === "ID_CARD" ? "ID_CARD_GENERATION_FAILED" : "EXPORT_FAILED",
          result: "FAILED",
          description: `${d.reportName} (${d.format}) failed with HTTP ${res.status}`,
          ...exportDetails("FAILED"),
        });
      }
      return res;
    }

    const fileName = fileNameOf(res);
    const declaredBytes = Number(res.headers.get("content-length")) || null;
    const recordCount =
      typeof ctx?.notes.recordCount === "number" ? (ctx.notes.recordCount as number) : d.kind === "ID_CARD" ? 1 : null;
    await recordAuditEvent({
      ...base,
      eventType: d.kind === "ID_CARD" ? "ID_CARD_GENERATED" : "EXPORT_GENERATED",
      description:
        d.kind === "ID_CARD"
          ? `ID card generated (${d.format})${fileName ? `: ${fileName}` : ""}`
          : `Export generated: ${d.reportName} (${d.format})${recordCount != null ? `, ${recordCount} record(s)` : ""}`,
      metadata: { fileName, bytes: declaredBytes, recordCount },
      ...exportDetails("GENERATED", { fileName, fileBytes: declaredBytes, recordCount }),
    });

    // Count bytes as they leave so delivery (or an aborted transfer) is recorded.
    const snapshot: AuditRequestContext | undefined = ctx ? { ...ctx, notes: { ...ctx.notes } } : undefined;
    const record = (delivered: boolean, bytes: number, reason?: string) => {
      const write = () =>
        recordAuditEvent({
          ...base,
          eventType: delivered
            ? d.deliveredEventType
              ? d.deliveredEventType
              : d.kind === "ID_CARD"
              ? "ID_CARD_DOWNLOADED"
              : "EXPORT_DELIVERED"
            : d.kind === "ID_CARD"
              ? "ID_CARD_DOWNLOAD_FAILED"
              : "EXPORT_FAILED",
          result: delivered ? "SUCCESS" : "FAILED",
          description: delivered
            ? `${fileName ?? d.reportName} sent to the browser (${bytes} bytes). Saving on the device is not observable by the server.`
            : `Transfer of ${fileName ?? d.reportName} stopped after ${bytes} bytes${reason ? `: ${reason}` : ""}`,
          metadata: { bytesSent: bytes },
          ...exportDetails(delivered ? "DELIVERED" : "FAILED", { fileName, fileBytes: bytes, recordCount }),
        });
      void (snapshot ? runWithAuditContext(snapshot, write) : write());
    };

    const reader = res.body.getReader();
    let sent = 0;
    let finished = false;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            controller.close();
            if (!finished) {
              finished = true;
              record(true, sent);
            }
            return;
          }
          sent += value.byteLength;
          controller.enqueue(value);
        } catch (error) {
          controller.error(error);
          if (!finished) {
            finished = true;
            record(false, sent, error instanceof Error ? error.message : "stream error");
          }
        }
      },
      cancel(reason) {
        void reader.cancel(reason).catch(() => undefined);
        if (!finished) {
          finished = true;
          record(false, sent, "connection closed by the client");
        }
      },
    });
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
  };
}
