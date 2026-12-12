import { z } from "zod";
import { randomBytes } from "node:crypto";
import db from "../config/database.js";
import {
  Business,
  Pharmacy,
  Medicine,
  AgentCredential,
  SyncRun,
  AuditEvent,
} from "../models/index.js";
import { digest } from "../utils/password.js";
import { medicineSchema } from "../utils/validation.js";
import { fail } from "../utils/response.js";
export const credentials = async (req, res) => {
  if (req.owner.role !== "Owner") throw fail(403, "Owner access is required.");
  const input = z
    .object({
      storeId: z.string().regex(/^\d+$/),
      action: z.enum(["issue", "revoke"]),
    })
    .strict()
    .parse(req.body);
  const store = await Pharmacy.findOne({
    where: {
      id: input.storeId,
      businessId: req.owner.businessId,
      suspended: false,
    },
  });
  if (!store) throw fail(404, "Pharmacy not found.");
  const token = randomBytes(32).toString("hex");
  await db.transaction(async (transaction) => {
    await Business.findByPk(req.owner.businessId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    await AgentCredential.destroy({
      where: { pharmacyId: store.id },
      transaction,
    });
    if (input.action === "issue")
      await AgentCredential.create(
        {
          tokenHash: digest(token),
          label: "Inventory agent",
          pharmacyId: store.id,
        },
        { transaction },
      );
    await AuditEvent.create(
      {
        pharmacyId: store.id,
        actor: req.owner.email,
        action: "Inventory agent credential " + input.action + "d",
      },
      { transaction },
    );
  });
  res.json(
    input.action === "issue"
      ? { token, message: "Save this token now. It is shown only once." }
      : { message: "Agent credential revoked." },
  );
};
export const inventory = async (req, res) => {
  const token = (req.get("authorization") || "").replace(/^Bearer /, "");
  if (!/^[a-f0-9]{64}$/.test(token))
    throw fail(401, "Invalid agent credential.");
  const credential = await AgentCredential.findByPk(digest(token));
  if (!credential) throw fail(401, "Invalid agent credential.");
  const input = z
    .object({
      batchId: z.string().min(1).max(100),
      rows: z.array(medicineSchema).min(1).max(10000),
      fullSnapshot: z.boolean().default(false),
    })
    .strict()
    .parse(req.body);
  const pharmacy = await Pharmacy.findByPk(credential.pharmacyId);
  if (!pharmacy || pharmacy.suspended) throw fail(403, "Pharmacy unavailable.");
  const payloadHash = digest(JSON.stringify(input)),
    runId = digest(pharmacy.id + ":" + input.batchId);
  const result = await db.transaction(async (transaction) => {
    const business = await Business.findByPk(pharmacy.businessId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (
      !(await AgentCredential.findByPk(credential.tokenHash, { transaction }))
    )
      throw fail(401, "Agent credential revoked.");
    const existingRun = await SyncRun.findByPk(runId, { transaction });
    if (existingRun) {
      if (existingRun.payloadHash !== payloadHash)
        throw fail(409, "This batch ID was used with different data.");
      return { records: existingRun.count, replayed: true };
    }
    await pharmacy.reload({ transaction, lock: transaction.LOCK.UPDATE });
    if (pharmacy.suspended) throw fail(403, "Pharmacy unavailable.");
    const existing = await Medicine.findAll({
        where: { pharmacyId: pharmacy.id },
        transaction,
      }),
      bySku = new Map(existing.map((row) => [row.sku.toLowerCase(), row]));
    const seen = new Set();
    const rows = input.rows.map((row) => {
      if (seen.has(row.sku.toLowerCase()))
        throw fail(422, "Duplicate stock code.");
      seen.add(row.sku.toLowerCase());
      const previous = bySku.get(row.sku.toLowerCase());
      return {
        ...row,
        pharmacyId: pharmacy.id,
        ...(previous ? { id: previous.id } : {}),
      };
    });
    await Medicine.bulkCreate(rows, {
      transaction,
      updateOnDuplicate: ["name", "pack", "quantity", "price", "updatedAt"],
    });
    if (input.fullSnapshot) {
      const missing = existing
        .filter((row) => !seen.has(row.sku.toLowerCase()))
        .map((row) => row.id);
      if (missing.length) {
        const { Op } = await import("sequelize");
        await Medicine.update(
          { quantity: 0 },
          {
            where: { pharmacyId: pharmacy.id, id: { [Op.in]: missing } },
            transaction,
          },
        );
      }
    }
    const now = new Date();
    await pharmacy.update(
      {
        stockUpdatedAt: now,
        settings: {
          ...(pharmacy.settings || {}),
          sync: {
            software: "API agent",
            connected: true,
            automatic: true,
            last: now.toISOString(),
            status: rows.length + " records synchronised",
          },
        },
      },
      { transaction },
    );
    await pharmacy.increment("recordRevision", { transaction });
    await business.increment("revision", { transaction });
    await SyncRun.create(
      { id: runId, payloadHash, count: rows.length, pharmacyId: pharmacy.id },
      { transaction },
    );
    await AuditEvent.create(
      {
        pharmacyId: pharmacy.id,
        actor: "Inventory agent",
        action: rows.length + " stock records synchronised",
      },
      { transaction },
    );
    return { records: rows.length, replayed: false };
  });
  res.json(result);
};
