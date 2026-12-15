import { z } from "zod";
import db from "../config/database.js";
import {
  Pharmacy,
  Business,
  SupportTicket,
  AuditEvent,
  Invoice,
} from "../models/index.js";
import { workspaceState } from "../services/workspace.service.js";
import { changeBusinessStoreLimit } from "../services/business-limits.service.js";
import { fail } from "../utils/response.js";
const schema = z
  .object({
    operations: z
      .array(
        z
          .object({
            kind: z.enum([
              "business.update",
              "pharmacy.update",
              "ticket.update",
              "invoice.mark-paid",
            ]),
            id: z.string().max(100),
            expectedVersion: z.string().optional(),
            data: z.unknown().optional(),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
export const getState = async (req, res) =>
  res.json(
    await db.transaction((transaction) =>
      workspaceState(req.owner, true, transaction),
    ),
  );
export const command = async (req, res) => {
  const { operations } = schema.parse(req.body);
  await db.transaction(async (transaction) => {
    for (const op of operations) {
      if (op.kind === "business.update") {
        await changeBusinessStoreLimit(
          op.id,
          op.data,
          op.expectedVersion,
          { realm: req.realm, actor: req.owner },
          transaction,
        );
        continue;
      }
      if (op.kind === "pharmacy.update") {
        const input = z
          .object({
            plan: z.literal("Kemisto Complete").optional(),
            suspended: z.boolean().optional(),
          })
          .strict()
          .parse(op.data);
        const pharmacy = await Pharmacy.findByPk(op.id, { transaction });
        if (!pharmacy) throw fail(404, "Pharmacy not found.");
        await Business.findByPk(pharmacy.businessId, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        await pharmacy.reload({ transaction, lock: transaction.LOCK.UPDATE });
        if (
          !op.expectedVersion ||
          String(pharmacy.recordRevision) !== op.expectedVersion
        )
          throw fail(409, "This pharmacy has changed. Reload before saving.");
        const settings = { ...(pharmacy.settings || {}) };
        if (input.plan) settings.plan = input.plan;
        await pharmacy.update(
          {
            settings,
            ...(input.suspended !== undefined
              ? { suspended: input.suspended }
              : {}),
          },
          { transaction },
        );
        await pharmacy.increment("recordRevision", { transaction });
        await Business.increment("revision", {
          where: { id: pharmacy.businessId },
          transaction,
        });
        await AuditEvent.create(
          {
            pharmacyId: pharmacy.id,
            actor: req.owner.email,
            action:
              "Superadmin updated pharmacy " + Object.keys(input).join(", "),
          },
          { transaction },
        );
      } else if (op.kind === "ticket.update") {
        const input = z
          .object({ status: z.enum(["Open", "Resolved"]) })
          .strict()
          .parse(op.data);
        const ticket = await SupportTicket.findByPk(op.id, { transaction });
        if (!ticket) throw fail(404, "Support request not found.");
        const ticketPharmacy = await Pharmacy.findByPk(ticket.pharmacyId, {
          transaction,
        });
        await Business.findByPk(ticketPharmacy.businessId, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        await ticket.reload({ transaction, lock: transaction.LOCK.UPDATE });
        if (
          !op.expectedVersion ||
          String(ticket.recordRevision) !== op.expectedVersion
        )
          throw fail(409, "This request has changed. Reload before saving.");
        await ticket.update(input, { transaction });
        await ticket.increment("recordRevision", { transaction });
        const store = await Pharmacy.findByPk(ticket.pharmacyId, {
          transaction,
        });
        await Business.increment("revision", {
          where: { id: store.businessId },
          transaction,
        });
        await AuditEvent.create(
          {
            pharmacyId: store.id,
            actor: req.owner.email,
            action: "Support request " + input.status.toLowerCase(),
          },
          { transaction },
        );
      } else {
        const invoice = await Invoice.findByPk(op.id, { transaction });
        if (!invoice) throw fail(404, "Invoice not found.");
        const invoicePharmacy = await Pharmacy.findByPk(invoice.pharmacyId, {
          transaction,
        });
        await Business.findByPk(invoicePharmacy.businessId, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        await invoice.reload({ transaction, lock: transaction.LOCK.UPDATE });
        if (invoice.plan !== "Kemisto Complete")
          throw fail(
            409,
            "This is a legacy plan request. Arrange current subscription billing during onboarding.",
          );
        if (invoice.status !== "Awaiting payment")
          throw fail(409, "This invoice has already been processed.");
        const input = z
          .object({ reference: z.string().trim().min(3).max(160) })
          .strict()
          .parse(op.data);
        const store = await Pharmacy.findByPk(invoice.pharmacyId, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        await invoice.update(
          { status: "Paid - " + input.reference },
          { transaction },
        );
        await store.update(
          { settings: { ...(store.settings || {}), plan: invoice.plan } },
          { transaction },
        );
        await store.increment("recordRevision", { transaction });
        await Business.increment("revision", {
          where: { id: store.businessId },
          transaction,
        });
        await AuditEvent.create(
          {
            pharmacyId: store.id,
            actor: req.owner.email,
            action:
              "Payment confirmed for invoice " +
              invoice.id +
              " reference " +
              input.reference,
          },
          { transaction },
        );
      }
    }
  });
  res.json({
    ...(await workspaceState(req.owner, true)),
    message: "Changes saved.",
  });
};
