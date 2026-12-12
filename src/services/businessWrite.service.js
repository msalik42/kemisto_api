import db from "../config/database.js";
import { Business, AuditEvent, Pharmacy } from "../models/index.js";
export async function businessWrite(account, action) {
  return db.transaction(async (transaction) => {
    const business = await Business.findByPk(account.businessId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const result = await action(transaction);
    await Pharmacy.increment("recordRevision", {
      where: { id: account.pharmacyId },
      transaction,
    });
    await business.increment("revision", { transaction });
    await AuditEvent.create(
      {
        pharmacyId: account.pharmacyId,
        actor: account.email,
        action: "Pharmacy records updated",
      },
      { transaction },
    );
    return result;
  });
}
