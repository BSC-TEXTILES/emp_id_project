import { NextRequest } from "next/server";
import { hashPassword as hash, verifyPassword as verify } from "../../lib/security/password";
import { db } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError, clientIp } from "../../lib/http";
import { changePasswordSchema } from "../../lib/validation";
import { sha256 } from "../../lib/crypto";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "../../lib/auth";
import { writeAudit } from "../../lib/audit";

const ARGON_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const POST = handler(async (req: NextRequest) => {
  const sessionUser = await requireApiUser();
  const body = await parseJson(req);
  const data = changePasswordSchema.parse(body);

  const user = await db.user.findUniqueOrThrow({ where: { id: sessionUser.id } });
  const valid = await verify(user.passwordHash, data.currentPassword).catch(() => false);
  if (!valid) {
    await writeAudit({
      actorId: sessionUser.id,
      actorName: sessionUser.name,
      actorRole: sessionUser.roleCode,
      action: "PASSWORD_CHANGED",
      entity: "user",
      entityId: user.id,
      result: "FAILED",
      details: "Password change failed: incorrect current password",
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    });
    throw new HttpError(400, "Current password is incorrect");
  }

  const passwordHash = await hash(data.newPassword, ARGON_OPTIONS);
  await db.user.update({
    where: { id: user.id },
    data: { passwordHash, passwordChangedAt: new Date() },
  });

  // Invalidate every other session for this account.
  const store = await cookies();
  const currentToken = store.get(SESSION_COOKIE)?.value ?? "";
  await db.session.deleteMany({
    where: { userId: user.id, NOT: { tokenHash: sha256(currentToken) } },
  });

  await writeAudit({
    actorId: sessionUser.id,
    actorName: sessionUser.name,
    actorRole: sessionUser.roleCode,
    action: "PASSWORD_CHANGED",
    entity: "user",
    entityId: user.id,
    result: "SUCCESS",
    details: "User changed own password and invalidated other active sessions",
    ip: clientIp(req),
    userAgent: req.headers.get("user-agent"),
  });

  return json({ ok: true });
});
