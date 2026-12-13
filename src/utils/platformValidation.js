import { z } from "zod";
import { validSlug } from "./tenancy.js";
import { normalisePhone } from "./registrationOtp.js";

const fields = {
  pharmacyName: z.string().trim().min(2).max(160),
  slug: z
    .string()
    .max(63)
    .refine(validSlug, "Choose a valid, unreserved website address."),
  ownerName: z.string().trim().min(2).max(160),
  ownerEmail: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),
  phone: z
    .string()
    .max(32)
    .transform(normalisePhone)
    .refine(
      (value) => value !== null,
      "Enter a valid store phone number with country code.",
    ),
  city: z.string().trim().max(100).default(""),
  plan: z.enum(["Starter", "Professional", "Business"]).default("Starter"),
};
export const createBusinessSchema = z.discriminatedUnion("accessMethod", [
  z.object({ ...fields, accessMethod: z.literal("invite") }).strict(),
  z
    .object({
      ...fields,
      accessMethod: z.literal("password"),
      password: z.string().min(12).max(128),
    })
    .strict(),
]);
