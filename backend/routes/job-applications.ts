import { NextRequest } from "next/server";
import crypto from "node:crypto";
import { prisma } from "../lib/db";
import { handler, json, requireApiUser, HttpError } from "../lib/http";
import { saveUploadedFile, ALLOWED_DOC_TYPES, ALLOWED_IMAGE_TYPES } from "../lib/storage";

export const GET = handler(async (req: NextRequest) => {
  await requireApiUser("job_applications.view");
  const p = req.nextUrl.searchParams;
  const q = p.get("q")?.trim();
  const status = p.get("status");
  const locationId = p.get("locationId");
  const position = p.get("position");
  const page = Math.max(1, Number(p.get("page") ?? 1));
  const pageSize = Math.min(100, Math.max(10, Number(p.get("pageSize") ?? 25)));

  const where: any = {};
  if (status) where.status = status;
  if (locationId) where.preferredLocationId = Number(locationId);
  if (position) where.applyingPosition = { contains: position };
  if (q) {
    where.OR = [
      { applicationNo: { contains: q } },
      { fullName: { contains: q } },
      { mobile: { contains: q } },
      { email: { contains: q } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.jobApplication.findMany({
      where,
      include: {
        preferredLocation: { select: { id: true, name: true } },
        convertedEmployee: { select: { id: true, employeeCode: true, fullName: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.jobApplication.count({ where }),
  ]);

  return json({ rows, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
});

export const POST = handler(async (req: NextRequest) => {
  const form = await req.formData();

  const fullName = (form.get("fullName") as string)?.trim();
  const mobile = (form.get("mobile") as string)?.trim();
  const email = (form.get("email") as string)?.trim() || null;
  const applyingPosition = (form.get("applyingPosition") as string)?.trim();

  if (!fullName || !mobile || !applyingPosition) {
    throw new HttpError(400, "Full name, mobile number and applying position are required");
  }

  const dateOfBirthStr = form.get("dateOfBirth") as string;
  const gender = form.get("gender") as "MALE" | "FEMALE" | "OTHER" | null;
  const address = (form.get("address") as string)?.trim() || null;
  const city = (form.get("city") as string)?.trim() || null;
  const state = (form.get("state") as string)?.trim() || null;
  const pincode = (form.get("pincode") as string)?.trim() || null;
  const highestQualification = (form.get("highestQualification") as string)?.trim() || null;
  const educationDetails = (form.get("educationDetails") as string)?.trim() || null;
  const totalExperience = (form.get("totalExperience") as string)?.trim() || null;
  const previousCompany = (form.get("previousCompany") as string)?.trim() || null;
  const previousDesignation = (form.get("previousDesignation") as string)?.trim() || null;
  const previousSalary = (form.get("previousSalary") as string)?.trim() || null;
  const expectedSalary = (form.get("expectedSalary") as string)?.trim() || null;
  const preferredLocationId = form.get("preferredLocationId") ? Number(form.get("preferredLocationId")) : null;

  let resumePath: string | null = null;
  let photoPath: string | null = null;

  const resume = form.get("resume");
  if (resume && resume instanceof File && resume.size > 0) {
    const saved = await saveUploadedFile(resume, {
      folder: "job-applications/resumes",
      allowed: ALLOWED_DOC_TYPES,
    });
    resumePath = saved.relativePath;
  }

  const photo = form.get("photo");
  if (photo && photo instanceof File && photo.size > 0) {
    const saved = await saveUploadedFile(photo, {
      folder: "job-applications/photos",
      allowed: ALLOWED_IMAGE_TYPES,
    });
    photoPath = saved.relativePath;
  }

  const applicationNo = `APP-${new Date().getFullYear()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

  const application = await prisma.jobApplication.create({
    data: {
      applicationNo,
      fullName,
      mobile,
      email,
      dateOfBirth: dateOfBirthStr ? new Date(dateOfBirthStr) : null,
      gender,
      address,
      city,
      state,
      pincode,
      highestQualification,
      educationDetails,
      totalExperience,
      previousCompany,
      previousDesignation,
      previousSalary,
      expectedSalary,
      applyingPosition,
      preferredLocationId,
      resumePath,
      photoPath,
      status: "NEW",
    },
  });

  return json(application, { status: 201 });
});
