import { destroySession, getSessionUser } from "../../lib/auth";
import { handler, json } from "../../lib/http";
import { writeAudit } from "../../lib/audit";

export const POST = handler(async () => {
  const user = await getSessionUser();
  await destroySession();
  if (user) {
    await writeAudit({
      actorId: user.id,
      actorName: user.name,
      action: "LOGOUT",
      entity: "user",
      entityId: user.id,
    });
  }
  return json({ ok: true });
});
