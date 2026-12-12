import { z } from "zod";
import { Op } from "sequelize";
import db from "../config/database.js";
import { Pharmacy, DailyMetric } from "../models/index.js";
import { fail } from "../utils/response.js";
const eventSchema = z
  .object({ type: z.enum(["visit", "search", "contact"]) })
  .strict();
export const recordEvent = async (req, res) => {
  const { type } = eventSchema.parse(req.body);
  const store = await Pharmacy.findOne({
    where: { slug: req.params.slug, published: true, suspended: false },
  });
  if (!store) throw fail(404, "Pharmacy not found.");
  const date = new Date().toISOString().slice(0, 10);
  await db.transaction(async (transaction) => {
    // Serialize counters by pharmacy, including creation of the first daily row.
    await store.reload({ transaction, lock: transaction.LOCK.UPDATE });
    const [metric] = await DailyMetric.findOrCreate({
      where: { pharmacyId: store.id, date },
      transaction,
    });
    await metric.increment(
      type === "visit" ? "visits" : type === "search" ? "searches" : "contacts",
      { transaction },
    );
  });
  res.status(204).end();
};
export const analytics = async (req, res) => {
  const input = z
    .object({
      storeId: z.coerce.number().int().positive(),
      days: z.coerce.number().int().min(1).max(90).default(7),
    })
    .parse(req.query);
  const store = await Pharmacy.findOne({
    where: { id: input.storeId, businessId: req.owner.businessId },
  });
  if (!store) throw fail(404, "Pharmacy not found.");
  const start = new Date();
  start.setUTCDate(start.getUTCDate() - input.days + 1);
  const rows = await DailyMetric.findAll({
    where: {
      pharmacyId: store.id,
      date: { [Op.gte]: start.toISOString().slice(0, 10) },
    },
    order: [["date", "ASC"]],
  });
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const series = Array.from({ length: input.days }, (_, index) => {
    const day = new Date(start);
    day.setUTCDate(day.getUTCDate() + index);
    const date = day.toISOString().slice(0, 10),
      row = byDate.get(date);
    return {
      date,
      visits: row?.visits || 0,
      searches: row?.searches || 0,
      contacts: row?.contacts || 0,
    };
  });
  res.json({
    series,
    totals: series.reduce(
      (sum, row) => ({
        visits: sum.visits + row.visits,
        searches: sum.searches + row.searches,
        contacts: sum.contacts + row.contacts,
      }),
      { visits: 0, searches: 0, contacts: 0 },
    ),
  });
};
