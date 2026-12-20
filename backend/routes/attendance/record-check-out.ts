import type { NextRequest } from "next/server";
import { z } from "zod";
import { handler, json, parseJson, requireApiUser } from "../../lib/http";
import { ATT_PERM } from "../../lib/attendance/constants";
import { requestIp } from "../../lib/attendance/common";
import { adminCheckOut } from "../../lib/attendance/service";
import { idParam } from "./_shared";

const schema = z.object({
  reason: z.string().trim().min(3, "Enter the reason").max(255),
  checkOutAt: z.string().datetime({ offset: true }).optional().nullable(),
});

/** HR / Admin: close an open check-in (forgotten check-out), with a reason. */
export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser(ATT_PERM.status);
  const { id } = await ctx.params;
  const body = schema.parse(await parseJson(req));
  return json(
    await adminCheckOut(user, idParam(id, "record id"), body.reason, { ip: requestIp(req), userAgent: req.headers.get("user-agent") }, body.checkOutAt ? new Date(body.checkOutAt) : undefined),
  );
});
