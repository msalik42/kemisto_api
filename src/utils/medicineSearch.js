import { z } from "zod";
import { validSlug } from "./tenancy.js";

const text = z
  .string()
  .trim()
  .max(100)
  .regex(/^[^\u0000-\u001f\u007f]*$/)
  .transform((value) => value.replace(/\s+/g, " "));
export const medicineSearchSchema = z
  .object({
    q: text.refine(
      (value) => value.length >= 2,
      "Enter at least two characters of the medicine name.",
    ),
    city: text.default(""),
    latitude: z.number().finite().min(-90).max(90).optional(),
    longitude: z.number().finite().min(-180).max(180).optional(),
    radiusKm: z
      .union([z.literal(5), z.literal(10), z.literal(25), z.literal(50)])
      .default(10),
    page: z.number().int().min(1).max(1000).default(1),
  })
  .strict()
  .refine(
    (value) =>
      (value.latitude === undefined) === (value.longitude === undefined),
    "Provide both location coordinates.",
  );
export const literalPattern = (value) =>
  "%" + value.replace(/[=%_]/g, "=$&") + "%";
export function pharmacySearchUrl(slug, q) {
  if (!validSlug(slug)) throw new Error("Invalid pharmacy address");
  const domain = process.env.BASE_DOMAIN || "kemisto.com";
  const url = new URL(process.env.STOREFRONT_ORIGIN || "https://" + domain);
  if (!["http:", "https:"].includes(url.protocol))
    throw new Error("Invalid storefront origin");
  url.hostname = slug + "." + domain;
  url.pathname = "/";
  url.search = "";
  url.hash = "";
  url.searchParams.set("q", q);
  return url.href;
}
