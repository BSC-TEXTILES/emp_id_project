/**
 * Filters of the ID Card Management list, shared by the page, bulk generation
 * and the records export. Always combine with the user's scope as a separate
 * AND branch: `{ AND: [employeeWhereFor(user), idCardFilterWhere(params)] }`.
 */
export function idCardFilterWhere(params: URLSearchParams | Record<string, string | undefined>): Record<string, unknown> {
  const get = (key: string) => (params instanceof URLSearchParams ? params.get(key) : params[key]) ?? "";
  const where: Record<string, unknown> = {};
  const q = get("q").trim().slice(0, 80);
  if (q) where.OR = [{ employeeCode: { contains: q } }, { fullName: { contains: q } }];
  const locationId = Number(get("locationId"));
  if (Number.isInteger(locationId) && locationId > 0) where.locationId = locationId;
  const sectionId = Number(get("sectionId"));
  if (Number.isInteger(sectionId) && sectionId > 0) where.sectionId = sectionId;
  const status = get("statusCode").trim();
  if (/^[A-Z_]{2,30}$/.test(status)) where.statusCode = status;
  const qr = get("qr");
  if (qr === "active") where.qrTokens = { some: { isActive: true } };
  else if (qr === "none") where.qrTokens = { none: {} };
  else if (qr === "revoked") where.AND = [{ qrTokens: { some: {} } }, { qrTokens: { none: { isActive: true } } }];
  return where;
}
