import { createHash, randomUUID } from "node:crypto";
import { UniqueConstraintError } from "sequelize";
import { z } from "zod";
import db from "../config/database.js";
import PartnerApplication from "../models/PartnerApplication.js";
import { GeoCity } from "../models/Geography.js";
import { INDIA_ID, UTTAR_PRADESH_ID } from "./geography.service.js";
import { fail } from "../utils/response.js";
export const partnerStatuses = [
  "New",
  "Contacted",
  "Interview scheduled",
  "Selected",
  "Not selected",
  "On hold",
];
export const partnerSchema = z
  .object({
    submissionKey: z.string().uuid(),
    fullName: z.string().trim().min(2).max(120),
    email: z
      .string()
      .trim()
      .email()
      .max(254)
      .transform((s) => s.toLowerCase()),
    phone: z
      .string()
      .trim()
      .regex(/^(?:\+91)?[6-9]\d{9}$/, "Enter a 10-digit Indian mobile number.")
      .transform((s) => (s.startsWith("+91") ? s : "+91" + s)),
    countryId: z.literal(INDIA_ID),
    stateId: z.literal(UTTAR_PRADESH_ID),
    cityId: z.number().int().positive(),
    locality: z.string().trim().max(160).default(""),
    pincode: z
      .string()
      .regex(/^(?:[1-9]\d{5})?$/)
      .default(""),
    coverage: z.string().trim().max(500).default(""),
    experience: z.enum([
      "New to this work",
      "Less than 1 year",
      "1-3 years",
      "3+ years",
    ]),
    skills: z
      .array(
        z.enum([
          "Field sales",
          "Software demos",
          "Pharmacy relationships",
          "Website setup",
          "Excel / CSV",
          "Customer training",
        ]),
      )
      .max(6)
      .transform((s) => [...new Set(s)].sort()),
    hasLaptop: z.boolean(),
    canTravel: z.boolean(),
    availability: z.enum(["Part time", "Full time", "Flexible"]),
    introduction: z.string().trim().min(20).max(1500),
    upResident: z.literal(true),
    consent: z.literal(true),
  })
  .strict();
export const reviewSchema = z
  .object({
    status: z.enum(partnerStatuses),
    internalNotes: z.string().trim().max(2000),
    interviewAt: z.string().datetime({ offset: true }).nullable(),
    expectedVersion: z.number().int().nonnegative(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.status === "Interview scheduled" && !value.interviewAt)
      ctx.addIssue({
        code: "custom",
        path: ["interviewAt"],
        message: "Choose an interview time.",
      });
  });
function receipt(row) {
  return {
    reference: row.reference,
    message:
      "Application received. We will review your details and may contact you for an interview.",
  };
}
export async function submitPartnerApplication(body) {
  const input = partnerSchema.parse(body);
  const requestHash = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");
  const retry = await PartnerApplication.findOne({
    where: { submissionKey: input.submissionKey },
  });
  if (retry) {
    if (retry.requestHash !== requestHash)
      throw fail(
        409,
        "This submission has changed. Please start a new application.",
      );
    return receipt(retry);
  }
  const city = await GeoCity.findOne({
    where: { id: input.cityId, stateId: UTTAR_PRADESH_ID, countryId: INDIA_ID },
  });
  if (!city) throw fail(422, "Choose a city in Uttar Pradesh from the list.");
  const { upResident, consent, ...values } = input;
  try {
    const row = await PartnerApplication.create({
      ...values,
      requestHash,
      cityName: city.name,
      reference:
        "KP-" +
        new Date().getUTCFullYear() +
        "-" +
        randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase(),
      consentAt: new Date(),
      consentVersion: "partner-v1",
    });
    return receipt(row);
  } catch (error) {
    if (!(error instanceof UniqueConstraintError)) throw error;
    const concurrent = await PartnerApplication.findOne({
      where: { submissionKey: input.submissionKey },
    });
    if (concurrent?.requestHash === requestHash) return receipt(concurrent);
    throw fail(
      409,
      "An application with these details already exists. Please wait for our team to contact you.",
    );
  }
}
export async function listPartnerApplications(query) {
  const filter = z
    .object({
      page: z.coerce.number().int().min(1).max(100000).default(1),
      cityId: z.coerce.number().int().positive().optional(),
      status: z.enum(partnerStatuses).optional(),
    })
    .strict()
    .parse(query);
  const where = { stateId: UTTAR_PRADESH_ID };
  if (filter.cityId) where.cityId = filter.cityId;
  if (filter.status) where.status = filter.status;
  const { rows, count } = await PartnerApplication.findAndCountAll({
    where,
    attributes: [
      "id",
      "reference",
      "fullName",
      "cityId",
      "cityName",
      "status",
      "createdAt",
    ],
    order: [
      ["createdAt", "DESC"],
      ["id", "ASC"],
    ],
    limit: 20,
    offset: (filter.page - 1) * 20,
  });
  return { applications: rows, total: count, page: filter.page, pageSize: 20 };
}
export async function getPartnerApplication(id) {
  z.string().uuid().parse(id);
  const row = await PartnerApplication.findByPk(id, {
    attributes: { exclude: ["requestHash", "submissionKey"] },
  });
  if (!row) throw fail(404, "Application not found.");
  return row;
}
export async function reviewPartnerApplication(id, body, actor) {
  z.string().uuid().parse(id);
  const input = reviewSchema.parse(body);
  return db.transaction(async (transaction) => {
    const row = await PartnerApplication.findByPk(id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!row) throw fail(404, "Application not found.");
    if (row.revision !== input.expectedVersion)
      throw fail(
        409,
        "Another reviewer changed this application. Reopen it before saving.",
      );
    await row.update(
      {
        status: input.status,
        internalNotes: input.internalNotes,
        interviewAt: input.interviewAt,
        reviewedBy: actor.id,
        reviewedAt: new Date(),
        revision: row.revision + 1,
      },
      { transaction },
    );
    return { message: "Application review saved." };
  });
}
