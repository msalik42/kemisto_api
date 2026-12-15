import { z } from "zod";
import { Business, Pharmacy, AuditEvent } from "../models/index.js";
import { fail } from "../utils/response.js";
export const storeLimitSchema = z
  .object({ storeLimit: z.number().int().min(1).max(1000) })
  .strict();
export const branchContactMessage =
  "You have reached your store limit. To create an additional branch, contact Kemisto at contact@kemisto.com or call +917007030885 (kemisto.com).";
// Caller holds the Business row lock throughout counting and insertion.
export async function ensureStoreCapacity(business, transaction) {
  const count = await Pharmacy.count({
    where: { businessId: business.id },
    transaction,
  });
  if (count >= (business.storeLimit ?? 1))
    throw fail(403, branchContactMessage);
}
export async function changeBusinessStoreLimit(
  id,
  body,
  expectedVersion,
  { realm, actor },
  transaction,
) {
  if (realm !== "platform" || !actor?.active || !actor.id)
    throw fail(403, "Superadmin access is required.");
  const input = storeLimitSchema.parse(body);
  if (!/^\d+$/.test(String(id))) throw fail(404, "Business not found.");
  const business = await Business.findByPk(id, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (!business) throw fail(404, "Business not found.");
  if (!expectedVersion || String(business.revision) !== expectedVersion)
    throw fail(
      409,
      "This business has changed. Reload before saving its store limit.",
    );
  const previous = business.storeLimit ?? 1;
  await business.update(input, { transaction });
  await business.increment("revision", { transaction });
  const pharmacy = await Pharmacy.findOne({
    where: { businessId: business.id },
    attributes: ["id"],
    order: [["id", "ASC"]],
    transaction,
  });
  if (pharmacy)
    await AuditEvent.create(
      {
        pharmacyId: pharmacy.id,
        actor: actor.email,
        action: `Superadmin changed business store limit from ${previous} to ${input.storeLimit}`,
      },
      { transaction },
    );
}
