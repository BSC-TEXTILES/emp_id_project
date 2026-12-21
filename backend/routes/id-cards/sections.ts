import { handler, noStore, requireApiUser } from "../../lib/http";
import { listAvailableSections } from "../../lib/id-card/section-export";

/** GET /api/id-cards/sections — dynamic list of sections with scoped employee counts. */
export const GET = handler(async () => {
  const user = await requireApiUser();
  const sections = await listAvailableSections(user);
  return noStore({ sections });
});
