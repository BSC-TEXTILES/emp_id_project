import { db } from "../db";
import { tryReadLocal } from "../storage";

/**
 * Reads an employee's photograph: the current photo, else the newest earlier
 * photo whose file still exists (same rule as GET /api/employees/:id/photo).
 */
export async function readEmployeePhoto(employeeId: number, photoPath: string | null): Promise<Buffer | null> {
  const current = await tryReadLocal(photoPath);
  if (current && current.length > 100) return current;
  let history: Array<{ filePath: string }> = [];
  try {
    history = (await db.employeePhoto.findMany({ where: { employeeId }, orderBy: { createdAt: "desc" }, select: { filePath: true } })) as Array<{ filePath: string }>;
  } catch {
    return null;
  }
  for (const h of history) {
    if (!h.filePath || h.filePath === photoPath) continue;
    const buffer = await tryReadLocal(h.filePath);
    if (buffer && buffer.length > 100) return buffer;
  }
  return null;
}

/** Neutral silhouette used on the public profile when the photograph file is unavailable. */
export const PHOTO_PLACEHOLDER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#848586"/>' +
  '<circle cx="60" cy="47" r="21" fill="#d9dadb"/><path d="M22 112c3-23 19-36 38-36s35 13 38 36z" fill="#d9dadb"/></svg>';
