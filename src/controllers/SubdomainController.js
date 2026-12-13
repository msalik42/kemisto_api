import { z } from "zod";
import { Pharmacy } from "../models/index.js";
import { slugSchema } from "../utils/workspaceValidation.js";
import { fail } from "../utils/response.js";
export const registrationAvailability = async (req, res) => {
  const { slug } = z.object({ slug: slugSchema }).strict().parse(req.query);
  const existing = await Pharmacy.findOne({
    where: { slug },
    attributes: ["id"],
  });
  res.json({
    slug,
    available: !existing,
    baseDomain: process.env.BASE_DOMAIN || "kemisto.com",
  });
};
export const availability = async (req, res) => {
  if (req.owner.role !== "Owner")
    throw fail(403, "Only the business owner can change the website address.");
  const { storeId, slug } = z
    .object({ storeId: z.string().regex(/^\d+$/), slug: slugSchema })
    .strict()
    .parse(req.query);
  const store = await Pharmacy.findOne({
    where: { id: storeId, businessId: req.owner.businessId },
    attributes: ["id", "slug", "suspended"],
  });
  if (!store) throw fail(404, "Pharmacy not found.");
  if (store.suspended)
    throw fail(403, "This pharmacy is suspended. Contact support.");
  const existing = await Pharmacy.findOne({
    where: { slug },
    attributes: ["id"],
  });
  res.json({
    slug,
    available: !existing || existing.id === store.id,
    current: slug === store.slug,
  });
};
