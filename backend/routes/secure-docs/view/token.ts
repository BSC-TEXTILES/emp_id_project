import { NextRequest } from "next/server";
import { handler, noStore, requireApiUser } from "../../../lib/http";
import { secureDocumentService } from "../../../lib/secure-docs/service";
import { requestMeta } from "../_shared";

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "X-Robots-Tag": "noindex, nofollow",
};

/** Watermarked rendition for an open view session (PDF bytes, image, or sheet cells as JSON). */
export const GET = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser();
  const { token } = await ctx.params;
  const download = req.nextUrl.searchParams.get("download") === "1";
  const content = await secureDocumentService.content(user, token, { download }, requestMeta(req));
  if (content.type === "sheet") return noStore(content.preview);
  const disposition = download ? `attachment; filename="${content.fileName}"` : "inline";
  const mime = content.type === "pdf" ? "application/pdf" : content.type === "image" ? "image/jpeg" : content.mime;
  return new Response(new Uint8Array(content.bytes), {
    headers: {
      ...PRIVATE_HEADERS,
      "Content-Type": mime,
      "Content-Length": String(content.bytes.length),
      "Content-Disposition": disposition,
      ...(content.type === "pdf" ? { "X-Page-Count": String(content.pageCount) } : {}),
    },
  });
});
