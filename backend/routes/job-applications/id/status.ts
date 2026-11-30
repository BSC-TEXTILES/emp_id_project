import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../../lib/http";

export const PATCH = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  await requireApiUser("job_applications.manage");
  const params = await ctx.params;
  const id = Number(params.id);

  const body = (await req.json()) as any;
  const { status, interviewDate, interviewNotes, selectionRemarks } = body;

  const existing = await prisma.jobApplication.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Job application not found");

  const updated = await prisma.jobApplication.update({
    where: { id },
    data: {
      status,
      interviewDate: interviewDate ? new Date(interviewDate) : undefined,
      interviewNotes: interviewNotes !== undefined ? interviewNotes : undefined,
      selectionRemarks: selectionRemarks !== undefined ? selectionRemarks : undefined,
    },
  });

  return json(updated);
});
