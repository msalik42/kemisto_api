import { Op } from "sequelize";
import db from "../config/database.js";
import { QrCode, QrCodeAssignmentHistory, Pharmacy } from "../models/index.js";
import { fail } from "../utils/response.js";
import {
  newQrCode,
  qrCodeSchema,
  qrGenerateSchema,
  qrMappingSchema,
  qrListSchema,
  qrPrintSchema,
  qrPublicUrl,
  qrDestination,
} from "../utils/qrCodes.js";

function platform(context) {
  if (
    context.realm !== "platform" ||
    !context.owner?.active ||
    !context.owner.id
  )
    throw fail(403, "Superadmin access is required.");
}
export function qrSummary(row) {
  return {
    code: row.code,
    status: row.status,
    pharmacyId: row.pharmacyId,
    revision: row.revision,
    assignedAt: row.assignedAt,
    createdAt: row.createdAt,
    url: qrPublicUrl(row.code),
  };
}
export async function generateQrCodes(body, context) {
  platform(context);
  const { quantity } = qrGenerateSchema.parse(body);
  return db.transaction(async (transaction) => {
    const rows = [];
    for (let i = 0; i < quantity; i++) {
      const row = await QrCode.create({ code: newQrCode() }, { transaction });
      await QrCodeAssignmentHistory.create(
        {
          qrCodeId: row.id,
          previousStatus: null,
          status: "Unassigned",
          actorId: context.owner.id,
          actorEmail: context.owner.email,
        },
        { transaction },
      );
      rows.push(qrSummary(row));
    }
    return { codes: rows };
  });
}
export async function listQrCodes(query, context) {
  platform(context);
  const input = qrListSchema.parse(query);
  const where = {};
  if (input.status) where.status = input.status;
  if (input.q) {
    // ORM equality avoids wildcard search over arbitrary URLs.
    const stores = await Pharmacy.findAll({
      where: { name: { [Op.substring]: input.q } },
      attributes: ["id"],
      limit: 1000,
    });
    where[Op.or] = [
      { code: input.q.toUpperCase() },
      { pharmacyId: { [Op.in]: stores.map((s) => s.id) } },
    ];
  }
  const { count, rows } = await QrCode.findAndCountAll({
    where,
    order: [["id", "DESC"]],
    limit: 25,
    offset: (input.page - 1) * 25,
  });
  return {
    codes: rows.map(qrSummary),
    total: count,
    page: input.page,
    pageSize: 25,
  };
}
export async function mapQrCode(code, body, context) {
  platform(context);
  qrCodeSchema.parse(code);
  const input = qrMappingSchema.parse(body);
  return db.transaction(async (transaction) => {
    const row = await QrCode.findOne({
      where: { code },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!row) throw fail(404, "QR code not found.");
    if (row.revision !== input.revision)
      throw fail(409, "This code has changed. Reload before assigning it.");
    if (input.pharmacyId) {
      const pharmacy = await Pharmacy.findByPk(input.pharmacyId, {
        transaction,
      });
      if (!pharmacy) throw fail(404, "Pharmacy not found.");
      if (pharmacy.suspended && row.pharmacyId !== input.pharmacyId)
        throw fail(409, "Choose an active pharmacy branch.");
    }
    const status = input.disabled
      ? "Disabled"
      : input.pharmacyId
        ? "Assigned"
        : "Unassigned";
    if (row.pharmacyId === input.pharmacyId && row.status === status)
      return qrSummary(row);
    await QrCodeAssignmentHistory.create(
      {
        qrCodeId: row.id,
        previousPharmacyId: row.pharmacyId,
        pharmacyId: input.pharmacyId,
        previousStatus: row.status,
        status,
        actorId: context.owner.id,
        actorEmail: context.owner.email,
      },
      { transaction },
    );
    await row.update(
      {
        pharmacyId: input.pharmacyId,
        status,
        assignedBy:
          input.pharmacyId === row.pharmacyId
            ? row.assignedBy
            : context.owner.id,
        assignedAt: input.pharmacyId
          ? input.pharmacyId === row.pharmacyId
            ? row.assignedAt
            : new Date()
          : null,
        revision: row.revision + 1,
      },
      { transaction },
    );
    return qrSummary(row);
  });
}
export async function qrHistory(code, context) {
  platform(context);
  qrCodeSchema.parse(code);
  const row = await QrCode.findOne({ where: { code } });
  if (!row) throw fail(404, "QR code not found.");
  const history = await QrCodeAssignmentHistory.findAll({
    where: { qrCodeId: row.id },
    order: [["id", "DESC"]],
    limit: 100,
  });
  return {
    code,
    history: history.map((h) => ({
      id: h.id,
      previousPharmacyId: h.previousPharmacyId,
      pharmacyId: h.pharmacyId,
      previousStatus: h.previousStatus,
      status: h.status,
      actor: h.actorEmail,
      createdAt: h.createdAt,
    })),
  };
}
export async function businessQrCodes(storeId, context) {
  if (context.realm !== "business" || !context.owner?.businessId)
    throw fail(403, "Business access is required.");
  if (!/^\d+$/.test(String(storeId))) throw fail(422, "Choose a pharmacy.");
  const pharmacy = await Pharmacy.findOne({
    where: { id: storeId, businessId: context.owner.businessId },
  });
  if (!pharmacy) throw fail(404, "Pharmacy not found.");
  const codes = await QrCode.findAll({
    where: { pharmacyId: pharmacy.id },
    order: [["id", "ASC"]],
  });
  return {
    codes: codes.map(qrSummary),
    destination: qrDestination(pharmacy),
    published: pharmacy.published && !pharmacy.suspended,
  };
}
export async function printableQrCodes(body, context) {
  const input = qrPrintSchema.parse(body);
  const where = { code: { [Op.in]: input.codes } };
  if (context.realm === "platform") platform(context);
  else {
    if (context.realm !== "business" || !context.owner?.businessId)
      throw fail(403, "Business access is required.");
    const pharmacies = await Pharmacy.findAll({
      where: { businessId: context.owner.businessId },
      attributes: ["id"],
    });
    where.pharmacyId = { [Op.in]: pharmacies.map((p) => p.id) };
    where.status = "Assigned";
  }
  const rows = await QrCode.findAll({ where });
  if (rows.length !== input.codes.length)
    throw fail(404, "One or more QR codes are unavailable.");
  return {
    layout: input.layout,
    codes: input.codes.map((code) =>
      qrSummary(rows.find((r) => r.code === code)),
    ),
  };
}
export async function resolveQrCode(code) {
  if (!qrCodeSchema.safeParse(code).success) return { state: "unknown" };
  const row = await QrCode.findOne({ where: { code } });
  if (!row) return { state: "unknown" };
  if (row.status === "Disabled") return { state: "disabled" };
  if (row.status !== "Assigned" || !row.pharmacyId)
    return { state: "unassigned" };
  const pharmacy = await Pharmacy.findByPk(row.pharmacyId);
  if (!pharmacy || !pharmacy.published || pharmacy.suspended)
    return { state: "unavailable" };
  return { state: "ready", url: qrDestination(pharmacy) };
}
