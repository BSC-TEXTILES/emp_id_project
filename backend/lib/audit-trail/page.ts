import { headers } from "next/headers";
import type { SessionUser } from "../auth";
import { resolveClientIp } from "../security/client-ip";
import { buildContext, runWithAuditContext } from "./context";
import { recordAuditEvent, type AuditEventInput } from "./ledger";

/**
 * Records an audit event from a server-rendered page (pages read the database
 * directly rather than through an API route, so they open their own context).
 * Never throws: page rendering must not fail because of tracking.
 */
export async function recordFromPage(user: SessionUser, input: AuditEventInput, path?: string) {
  try {
    const h = await headers();
    const ctx = buildContext({
      ip: resolveClientIp({ headers: h }),
      userAgent: h.get("user-agent"),
      method: "GET",
      path: path ?? null,
    });
    ctx.actor = { id: user.id, name: user.name, roleCode: user.roleCode, sessionId: user.sessionId };
    await runWithAuditContext(ctx, () => recordAuditEvent(input));
  } catch (error) {
    console.error("[audit-trail] page event not recorded", error);
  }
}
