import { promises as dns } from "node:dns";
import { z } from "zod";
import { Pharmacy, Business, AuditEvent } from "../models/index.js";
import db from "../config/database.js";
import { fail } from "../utils/response.js";
export const details = async (req, res) => {
  if (req.owner.role !== "Owner") throw fail(403, "Owner access is required.");
  const store = await Pharmacy.findOne({
    where: { id: req.query.storeId, businessId: req.owner.businessId },
  });
  if (!store) throw fail(404, "Pharmacy not found.");
  res.json({
    domain: store.customDomain,
    status: store.domainVerifiedAt ? "Verified" : "Pending",
    txtName: store.customDomain ? "_kemisto." + store.customDomain : "",
    txtValue: store.domainToken
      ? "kemisto-verification=" + store.domainToken
      : "",
    cname: process.env.STOREFRONT_CNAME || "sites.kemisto.com",
  });
};
export const verify = async (req, res) => {
  if (req.owner.role !== "Owner") throw fail(403, "Owner access is required.");
  const { storeId } = z
    .object({ storeId: z.string().regex(/^\d+$/) })
    .strict()
    .parse(req.body);
  const store = await Pharmacy.findOne({
    where: { id: storeId, businessId: req.owner.businessId },
  });
  if (!store?.customDomain || !store.domainToken)
    throw fail(422, "Configure a custom domain first.");
  let verified = false;
  try {
    const records = await dns.resolveTxt("_kemisto." + store.customDomain);
    verified = records.some(
      (parts) => parts.join("") === "kemisto-verification=" + store.domainToken,
    );
  } catch {}
  if (!verified)
    throw fail(
      422,
      "The verification TXT record was not found. Check your DNS and try again.",
    );
  await db.transaction(async (transaction) => {
    const business = await Business.findByPk(req.owner.businessId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const current = await Pharmacy.findByPk(store.id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (current.domainToken !== store.domainToken)
      throw fail(409, "The domain changed. Try verifying again.");
    await current.update({ domainVerifiedAt: new Date() }, { transaction });
    await business.increment("revision", { transaction });
    await AuditEvent.create(
      {
        pharmacyId: store.id,
        actor: req.owner.email,
        action: "Custom domain verified",
      },
      { transaction },
    );
  });
  res.json({
    message:
      "Domain ownership verified. Configure the CNAME and HTTPS at your hosting provider.",
  });
};
