import { z } from "zod";
import { validSlug } from "./tenancy.js";
import { normalisePhone } from "./registrationOtp.js";
const text = (max) => z.string().trim().max(max);
const required = (max) => text(max).min(1);
export const pharmacySchema = z
  .object({
    name: required(160),
    description: text(3000).default(""),
    address: text(500).default(""),
    city: text(100).default(""),
    phone: text(25)
      .regex(/^[+\d ()-]*$/)
      .default(""),
    email: z.union([z.string().email().max(254), z.literal("")]).default(""),
    hours: text(250).default(""),
    published: z.boolean().optional(),
  })
  .strict();
export const credentials = z.object({
  email: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((s) => s.toLowerCase()),
  password: z.string().min(12).max(128),
});
export const registration = credentials
  .extend({
    name: required(160),
    phone: z
      .string()
      .max(32)
      .transform(normalisePhone)
      .refine(
        (phone) => phone !== null,
        "Enter a valid mobile number with country code.",
      ),
    whatsappConsent: z.literal(true),
    slug: text(63).refine(
      validSlug,
      "Choose a lowercase subdomain using letters, numbers and hyphens.",
    ),
  })
  .strict();
export const googleToken = z
  .object({ idToken: z.string().min(100).max(16384) })
  .strict();
export const googleRegistration = registration
  .omit({ email: true, password: true })
  .extend({ idToken: googleToken.shape.idToken })
  .strict();
export const registrationWithoutOtp = registration.extend({
  whatsappConsent: z.boolean().optional().default(false),
});
export const googleRegistrationWithoutOtp = googleRegistration.extend({
  phone: registration.shape.phone.refine(
    (phone) => /^\+91[6-9]\d{9}$/.test(phone),
    "Enter a valid 10-digit Indian mobile number starting with 6, 7, 8 or 9.",
  ),
  whatsappConsent: z.boolean().optional().default(false),
});
export const medicineSchema = z
  .object({
    name: required(180),
    sku: required(100),
    pack: text(100).default(""),
    quantity: z.number().int().min(0).max(100000000),
    price: z.number().min(0).max(99999999.99).nullable().default(null),
  })
  .strict();
export const licenceSchema = z
  .object({
    number: required(100),
    holder: required(160),
    premises: text(500).default(""),
    visible: z.boolean().default(false),
  })
  .strict();
export const pharmacistSchema = z
  .object({
    name: required(160),
    qualification: text(160).default(""),
    registration: required(100),
    visible: z.boolean().default(false),
  })
  .strict();
export const pagination = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  q: text(100).default(""),
});
