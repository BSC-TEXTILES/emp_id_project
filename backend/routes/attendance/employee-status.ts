import type { NextRequest } from "next/server";
import { z } from "zod";
import { handler, json, parseJson, requireApiUser } from "../../lib/http";
import { ATT_PERM, SETTABLE_STATUS_CODES } from "../../lib/attendance/constants";
import { requestIp } from "../../lib/attendance/common";
import { changeEmployeeStatus } from "../../lib/attendance/service";
import { idParam } from "./_shared";

const schema = z.object({
  statusCode: z.enum(SETTABLE_STATUS_CODES),
  reason: z.string().trim().max(500).optional().nullable(),
});

/** HR / Admin: change an employee's working / employment status (logged, alerts sent). */
export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser(ATT_PERM.status);
  const { id } = await ctx.params;
  const body = schema.parse(await parseJson(req));
  return json(
    await changeEmployeeStatus(user, idParam(id, "employee id"), body.statusCode, body.reason?.trim() || null, {
      ip: requestIp(req),
      userAgent: req.headers.get("user-agent"),
    }),
  );
});
