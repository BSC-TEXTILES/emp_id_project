import { permanentRedirect } from "next/navigation";

/**
 * Cards printed before the digital profile encode /employee/verify/<token>.
 * They keep working: the link now opens the same token's digital profile.
 */
export default async function LegacyVerifyRedirect({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const clean = decodeURIComponent(token).split("/").filter(Boolean).pop() ?? "";
  permanentRedirect(`/employee/profile/${encodeURIComponent(clean)}`);
}
