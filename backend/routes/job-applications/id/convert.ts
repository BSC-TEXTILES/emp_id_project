import { NextRequest } from "next/server";
import crypto from "node:crypto";
import { prisma } from "../../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../../lib/http";
import { nextEmployeeCode } from "../../../lib/employee-code";

export const POST = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("job_applications.manage");
  const params = await ctx.params;
  const id = Number(params.id);

  const app = await prisma.jobApplication.findUnique({ where: { id } });
  if (!app) throw new HttpError(404, "Job application not found");
  if (app.convertedEmployeeId) {
    throw new HttpError(409, "This candidate has already been converted to an employee");
  }

  const body = (await req.json()) as any;
  const { employeeCode, joiningDate, departmentId, designationId, locationId, sectionId, floorId } = body;

  if (!joiningDate || !departmentId || !designationId || !locationId) {
    throw new HttpError(400, "joiningDate, departmentId, designationId and locationId are required");
  }

  const newEmployee = await prisma.$transaction(async (tx) => {
    const empCode = employeeCode ? employeeCode.trim() : await nextEmployeeCode(tx);

    const emp = await tx.employee.create({
      data: {
        employeeCode: empCode,
        fullName: app.fullName,
        fatherName: "As per application",
        mobile: app.mobile,
        email: app.email,
        gender: app.gender,
        dateOfBirth: app.dateOfBirth,
        currentAddress: app.address || "Address as per job application",
        state: app.state,
        district: app.city,
        pincode: app.pincode,
        highestQualification: app.highestQualification,
        educationDetails: app.educationDetails,
        previousCompany: app.previousCompany,
        totalExperience: app.totalExperience,
        departmentId: Number(departmentId),
        designationId: Number(designationId),
        locationId: Number(locationId),
        sectionId: sectionId ? Number(sectionId) : null,
        floorId: floorId ? Number(floorId) : null,
        joiningDate: new Date(joiningDate),
        statusCode: "ACTIVE",
        createdById: user.id,
      },
    });

    if (app.photoPath) {
      await tx.employeePhoto.create({
        data: {
          employeeId: emp.id,
          filePath: app.photoPath,
          mimeType: "image/jpeg",
          size: 1024,
          isPrimary: true,
          uploadedById: user.id,
        },
      });
    }

    await tx.jobApplication.update({
      where: { id },
      data: {
        status: "JOINED",
        convertedEmployeeId: emp.id,
        convertedAt: new Date(),
        convertedById: user.id,
      },
    });

    // Automatically generate a unique QR code for the new employee!
    const token = `QR_${empCode}_${crypto.randomBytes(16).toString("hex")}`;
    await tx.employeeQrToken.create({
      data: {
        employeeId: emp.id,
        token,
        isActive: true,
        createdById: user.id,
      },
    });

    return emp;
  });

  return json(newEmployee, { status: 201 });
});
