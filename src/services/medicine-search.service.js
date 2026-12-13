import { QueryTypes } from "sequelize";
import db from "../config/database.js";
import {
  medicineSearchSchema,
  literalPattern,
  pharmacySearchUrl,
} from "../utils/medicineSearch.js";

const PAGE_SIZE = 8;
const coordinate = (name) =>
  `CASE WHEN JSON_TYPE(JSON_EXTRACT(p.settings, '$.location.${name}')) IN ('INTEGER','DOUBLE','DECIMAL') THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(p.settings, '$.location.${name}')) AS DECIMAL(10,7)) ELSE NULL END`;
const lat = coordinate("latitude"),
  lon = coordinate("longitude");
// Clamp floating-point rounding at antipodes. Distance is straight-line kilometres.
const distance = `(6371 * 2 * ASIN(SQRT(LEAST(1, GREATEST(0, POW(SIN(RADIANS((${lat}) - :latitude) / 2), 2) + COS(RADIANS(:latitude)) * COS(RADIANS(${lat})) * POW(SIN(RADIANS((${lon}) - :longitude) / 2), 2))))))`;

export async function searchMedicines(body, existingTransaction) {
  const input = medicineSearchSchema.parse(body);
  const nearby = input.latitude !== undefined;
  const conditions = [
    "p.published = 1",
    "p.suspended = 0",
    `EXISTS (SELECT 1 FROM medicines m WHERE m.pharmacy_id = p.id AND m.quantity > 0 AND m.name LIKE :medicine ESCAPE '=')`,
  ];
  const replacements = {
    medicine: literalPattern(input.q),
    city: literalPattern(input.city),
    latitude: input.latitude ?? null,
    longitude: input.longitude ?? null,
    radiusKm: input.radiusKm,
    limit: PAGE_SIZE,
  };
  if (input.city)
    conditions.push(
      "(p.city LIKE :city ESCAPE '=' OR p.address LIKE :city ESCAPE '=')",
    );
  if (nearby)
    conditions.push(
      `(${lat}) BETWEEN -90 AND 90`,
      `(${lon}) BETWEEN -180 AND 180`,
      `${distance} <= :radiusKm`,
    );
  const where = conditions.join(" AND ");
  const read = async (transaction) => {
    const query = (sql, values = replacements) =>
      db.query(sql, {
        replacements: values,
        type: QueryTypes.SELECT,
        transaction,
      });
    const [count] = await query(
      `SELECT COUNT(*) AS total FROM pharmacies p WHERE ${where}`,
    );
    const total = Number(count.total),
      totalPages = Math.ceil(total / PAGE_SIZE);
    const page = Math.min(input.page, Math.max(1, totalPages));
    const stores = total
      ? await query(
          `SELECT p.id, p.slug, p.name, p.address, p.city, p.phone, p.stock_updated_at AS stockUpdatedAt,
      ${nearby ? distance : "NULL"} AS distanceKm,
      (${lat}) AS latitude, (${lon}) AS longitude,
      (p.description LIKE 'Fictional pharmacy created for local development.%') AS sample
      FROM pharmacies p WHERE ${where}
      ORDER BY ${nearby ? "distanceKm ASC," : ""} p.name ASC, p.id ASC LIMIT :limit OFFSET :offset`,
          { ...replacements, offset: (page - 1) * PAGE_SIZE },
        )
      : [];
    // At most three public stock matches per store, in one bounded query.
    const medicineReplacements = { medicine: replacements.medicine };
    const selections = stores.map((store, index) => {
      medicineReplacements["store" + index] = store.id;
      return `(SELECT pharmacy_id AS pharmacyId, name, pack, price FROM medicines WHERE pharmacy_id = :store${index} AND quantity > 0 AND name LIKE :medicine ESCAPE '=' ORDER BY name ASC, id ASC LIMIT 3)`;
    });
    const medicines = selections.length
      ? await query(selections.join(" UNION ALL "), medicineReplacements)
      : [];
    return {
      total,
      page,
      pageSize: PAGE_SIZE,
      totalPages,
      mode: nearby ? "nearby" : input.city ? "city" : "all",
      radiusKm: nearby ? input.radiusKm : null,
      stores: stores.map((store) => ({
        slug: store.slug,
        name: store.name,
        address: store.address || "",
        city: store.city || "",
        phone: store.phone || "",
        stockUpdatedAt: store.stockUpdatedAt
          ? new Date(store.stockUpdatedAt).toISOString()
          : null,
        distanceKm:
          store.distanceKm === null
            ? null
            : Math.round(Number(store.distanceKm) * 100) / 100,
        location:
          store.latitude !== null &&
          store.longitude !== null &&
          Math.abs(Number(store.latitude)) <= 90 &&
          Math.abs(Number(store.longitude)) <= 180
            ? {
                latitude: Number(store.latitude),
                longitude: Number(store.longitude),
              }
            : null,
        websiteUrl: pharmacySearchUrl(store.slug, input.q),
        sample: !!store.sample,
        medicines: medicines
          .filter((row) => Number(row.pharmacyId) === Number(store.id))
          .map((row) => ({
            name: row.name,
            pack: row.pack || "",
            price: row.price === null ? null : String(row.price),
            inStock: true,
          })),
      })),
    };
  };
  return existingTransaction ? read(existingTransaction) : db.transaction(read);
}
