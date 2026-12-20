import { redirect } from "next/navigation";
import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { landingPathFor } from "@bsc/backend/lib/landing";
import { EntryExitView } from "@/components/security/entry-exit-view";

export const dynamic = "force-dynamic";

export default async function EntryExitTrackingPage() {
  const user = await requirePageUser();
  if (!can(user, "security.view") && !can(user, "attendance.view")) {
    redirect(`${landingPathFor(user)}?denied=1`);
  }
  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Entry &amp; Exit Tracking</h1>
        <p className="page-subtitle">
          Timestamped employee gate entry and exit transactions with security guard identity, session ID, location, and duplicate-scan protection.
        </p>
      </div>
      <EntryExitView />
    </div>
  );
}
