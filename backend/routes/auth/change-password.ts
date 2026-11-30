import { NextRequest } from "next/server";
import { hash, verify } from "@node-rs/argon2";
import { prisma } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, HttpError } from "../../lib/http";
import { changePasswordSchema } from "../../lib/validation";
import { sha256 } from "../../lib/crypto";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "../../lib/auth";

const ARGON_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const POST = handler(async (req: NextRequest) => {
  const sessionUser = await requireApiUser();
  const body = await parseJson(req);
  const data = changePasswordSchema.parse(body);

  const user = await prisma.user.findUniqueOrThrow({ where: { id: sessionUser.id } });
  const valid = await verify(user.passwordHash, data.currentPassword).catch(() => false);
  if (!valid) throw new HttpError(400, "Current password is incorrect");

  const passwordHash = await hash(data.newPassword, ARGON_OPTIONS);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash, passwordChangedAt: new Date() },
  });

  // Invalidate every other session for this account.
  const store = await cookies();
  const currentToken = store.get(SESSION_COOKIE)?.value ?? "";
  await prisma.session.deleteMany({
    where: { userId: user.id, NOT: { tokenHash: sha256(currentToken) } },
  });

  return json({ ok: true });
});
