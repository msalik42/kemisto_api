import { z } from "zod";
import { openingHoursSchema } from "./openingHours.js";
import { validSlug } from "./tenancy.js";
import {
  medicineSchema,
  licenceSchema,
  pharmacistSchema,
  pharmacySchema,
} from "./validation.js";

const image = z
  .string()
  .max(2800000)
  .refine((value) => {
    if (!value) return true;
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(
      value,
    );
    if (!match) return false;
    const bytes = Buffer.from(match[2], "base64");
    if (bytes.length > 2 * 1024 * 1024) return false;
    if (match[1] === "png")
      return bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
    if (match[1] === "jpeg")
      return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    return (
      bytes.subarray(0, 4).toString() === "RIFF" &&
      bytes.subarray(8, 12).toString() === "WEBP"
    );
  }, "Use a PNG, JPG or WebP image under 2 MB.");
export const designNames = [
  "Emerald Healthcare",
  "Clinical Blue",
  "Premium Teal",
  "Modern Purple",
  "Minimal Navy",
  "Natural Olive",
  "Midnight Blue",
  "Forest After Dark",
  "Plum Night",
  "Warm Sand",
  "Coastal Sky",
  "Slate Studio",
];
export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(63)
  .refine(
    validSlug,
    "Use 1-63 lowercase letters, numbers or hyphens. Start and end with a letter or number, and avoid reserved names.",
  );
export const locationSchema = z
  .object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    accuracyMeters: z.number().finite().nonnegative().nullable().default(null),
  })
  .strict();
export const qrCodeSchema = z
  .object({
    heading: z.string().trim().min(1).max(80),
    caption: z.string().trim().min(1).max(180),
    showPhone: z.boolean(),
  })
  .strict();
export const prices = { Starter: 999, Professional: 1999, Business: 3999 };
export const storePatch = pharmacySchema
  .partial()
  .extend({
    slug: slugSchema.optional(),
    logo: image.optional(),
    storePhoto: image.optional(),
    openingHours: openingHoursSchema.nullable().optional(),
    location: locationSchema.nullable().optional(),
    qrCode: qrCodeSchema.nullable().optional(),
    template: z.enum(designNames).optional(),
    plan: z.enum(["Starter", "Professional", "Business"]).optional(),
    domain: z
      .string()
      .trim()
      .toLowerCase()
      .max(253)
      .refine(
        (value) =>
          !value ||
          /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(value),
      )
      .optional(),
  })
  .strict();
export const branchSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    slug: z.string().refine(validSlug),
    city: z.string().trim().max(100),
  })
  .strict();
export const resources = {
  medicines: medicineSchema,
  licences: licenceSchema,
  pharmacists: pharmacistSchema.extend({ photo: image.default("") }),
};
export const staffSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    email: z
      .string()
      .email()
      .max(254)
      .transform((s) => s.toLowerCase()),
    role: z.enum(["Manager", "Viewer"]),
  })
  .strict();
export const ticketSchema = z
  .object({
    subject: z.string().trim().min(1).max(160),
    message: z.string().trim().min(1).max(2000),
  })
  .strict();
export const batchSchema = z
  .object({
    revision: z.number().int().min(0),
    operations: z
      .array(
        z
          .object({
            kind: z.string().max(50),
            storeId: z.string().max(100).optional(),
            id: z.string().max(100).optional(),
            data: z.unknown().optional(),
          })
          .strict(),
      )
      .min(1)
      .max(1000),
  })
  .strict();
