import { randomInt } from "node:crypto";
import { z } from "zod";
import { validSlug } from "./tenancy.js";
const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const newQrCode = () =>
  Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]).join(
    "",
  );
export const qrCodeSchema = z.string().regex(/^[2-9A-HJ-NP-Z]{10}$/);
export const qrGenerateSchema = z
  .object({ quantity: z.number().int().min(1).max(100) })
  .strict();
export const qrMappingSchema = z
  .object({
    revision: z.number().int().min(0),
    pharmacyId: z.number().int().positive().nullable(),
    disabled: z.boolean(),
  })
  .strict();
export const qrPrintSchema = z
  .object({
    codes: z
      .array(qrCodeSchema)
      .min(1)
      .max(100)
      .refine(
        (codes) => new Set(codes).size === codes.length,
        "Choose each code once.",
      ),
    layout: z.enum(["A5", "A4-1", "A4-2", "A4-4"]).default("A5"),
  })
  .strict();
export const qrListSchema = z
  .object({
    q: z.string().trim().max(100).default(""),
    status: z.enum(["Unassigned", "Assigned", "Disabled", ""]).default(""),
    page: z.coerce.number().int().min(1).max(100000).default(1),
  })
  .strict();
export function qrPublicOrigin() {
  const url = new URL(
    process.env.QR_PUBLIC_ORIGIN ||
      process.env.LANDING_ORIGIN ||
      "https://kemisto.com",
  );
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    (process.env.NODE_ENV === "production" && url.protocol !== "https:")
  )
    throw new Error("Invalid QR public origin");
  return url.origin;
}
export const qrPublicUrl = (code) =>
  `${qrPublicOrigin()}/q/${qrCodeSchema.parse(code)}`;
export function qrDestination(pharmacy) {
  const domain = process.env.BASE_DOMAIN || "kemisto.com";
  const url = new URL(process.env.STOREFRONT_ORIGIN || "https://" + domain);
  if (
    !validSlug(pharmacy.slug) ||
    !["https:", "http:"].includes(url.protocol) ||
    url.hostname !== domain ||
    url.username ||
    url.password
  )
    throw new Error("Invalid pharmacy destination");
  url.hostname = pharmacy.slug + "." + domain;
  url.pathname = "/";
  url.search = "";
  url.hash = "";
  return url.href;
}
