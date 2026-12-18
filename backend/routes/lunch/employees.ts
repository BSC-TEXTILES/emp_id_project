import { z } from "zod";
import { can } from "../../lib/auth";
import { writeAudit } from "../../lib/audit";
import { db } from "../../lib/db";
import { generateEmployeeCode, reserveManualEmployeeCode } from "../../lib/employee-code";
import { clientIp, handler, HttpError, json, parseJson, requireApiUser } from "../../lib/http";
import { LUNCH_PERM } from "../../lib/lunch/constants";
import { lookupEmployees } from "../../lib/lunch/records";
import { getSettings } from "../../lib/settings";

/** Employee search for the lunch entry form, limited to the caller's data scope. */
export const GET = handler(async (req) => {
  const user = await requireApiUser(LUNCH_PERM.view);
  const sp = req.nextUrl.searchParams;
  const id = Number(sp.get("id"));
  return json({ employees: await lookupEmployees(user, sp.get("q")?.trim().slice(0, 60) || null, Number.isInteger(id) && id > 0 ? id : null) });
});

const quickCreateSchema = z.object({
  fullName: z.string().trim().min(2, "Enter the employee's full name").max(120),
  employeeCode: z.string().trim().max(30).optional().nullable(),
  locationId: z.coerce.number().int().positive().optional().nullable(),
  mobile: z.string().trim().max(20).optional().nullable(),
});

/** Quick-creates an employee in the employee master from the Lunch Amount form when missing. */
export const POST = handler(async (req) => {
  const user = await requireApiUser(LUNCH_PERM.create);
  if (!can(user, "employees.create")) {
    throw new HttpError(403, "You do not have permission to add new employees to the master");
  }
  const body = quickCreateSchema.parse(await parseJson(req));
  const fullName = body.fullName.toUpperCase();
  const locationId = body.locationId ?? (user.scopeLocationIds.length === 1 ? user.scopeLocationIds[0] : null);

  if (locationId && user.scopeLocationIds.length && !user.scopeLocationIds.includes(locationId)) {
    throw new HttpError(403, "That location is outside your access");
  }

  const settings = await getSettings();
  const loc = locationId
    ? await db.location.findUnique({ where: { id: locationId }, select: { id: true, code: true, name: true } })
    : null;
  if (locationId && !loc) throw new HttpError(422, "Select a valid location");

  const created = await db.$transaction(async (tx) => {
    const employeeCode = body.employeeCode?.trim()
      ? await reserveManualEmployeeCode(tx, body.employeeCode.trim().toUpperCase())
      : await generateEmployeeCode(tx, {
          prefix: settings.employeeIdPrefix,
          padding: settings.employeeIdPadding,
          location: loc?.name || loc?.code,
        });

    return tx.employee.create({
      data: {
        employeeCode,
        fullName,
        guardianRelation: "FATHER",
        fatherName: "NOT PROVIDED",
        mobile: body.mobile?.trim() || "0000000000",
        statusCode: "ACTIVE",
        locationId: loc?.id ?? null,
        joiningDate: new Date(),
      },
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        statusCode: true,
        locationId: true,
        location: { select: { code: true, name: true } },
        department: { select: { name: true } },
        designation: { select: { name: true } },
      },
    });
  });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "EMPLOYEE_QUICK_CREATED",
    entity: "employee",
    entityId: created.id,
    details: `${created.employeeCode} · ${created.fullName}`,
    ip: clientIp(req),
  });

  return json(
    {
      employee: {
        id: created.id,
        employeeCode: created.employeeCode,
        fullName: created.fullName,
        statusCode: created.statusCode,
        locationId: created.locationId,
        locationCode: created.location?.code ?? null,
        locationName: created.location?.name ?? null,
        departmentName: created.department?.name ?? null,
        designationName: created.designation?.name ?? null,
        hasPhoto: false,
      },
    },
    { status: 201 },
  );
});
