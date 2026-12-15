import { NextRequest } from "next/server";
import { handler, noStore, requireApiUser } from "../../lib/http";
import { emailService } from "../../lib/email/email-service";

/** Email delivery history with status counts and SMTP configuration status (no secrets). */
export const GET = handler(async (req: NextRequest) => {
  await requireApiUser("email.view");
  const p = req.nextUrl.searchParams;
  return noStore(
    await emailService.list({
      status: p.get("status") ?? undefined,
      search: p.get("search")?.trim() || undefined,
      page: Number(p.get("page") ?? 1),
      pageSize: Number(p.get("pageSize") ?? 25),
    }),
  );
});
