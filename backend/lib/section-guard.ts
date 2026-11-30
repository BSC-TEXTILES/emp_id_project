import type { SessionUser } from "./auth";
import { HttpError } from "./http";
import { sectionAccess, SECTIONS, type SectionKey } from "./sections";

/** Throws 403 unless the user may view (or edit) the given profile section. */
export function requireSection(user: SessionUser, key: SectionKey, action: "view" | "edit" = "view") {
  const access = sectionAccess(user);
  if (!(action === "edit" ? access.edit : access.view).has(key)) {
    const label = SECTIONS.find((s) => s.key === key)?.label ?? key;
    throw new HttpError(403, `You do not have permission to ${action} ${label}`);
  }
}

export function canSection(user: SessionUser | null, key: SectionKey, action: "view" | "edit" = "view"): boolean {
  if (!user) return false;
  const access = sectionAccess(user);
  return (action === "edit" ? access.edit : access.view).has(key);
}
