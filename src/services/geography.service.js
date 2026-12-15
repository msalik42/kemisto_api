import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import db from "../config/database.js";
import { GeoCountry, GeoState, GeoCity } from "../models/Geography.js";
export const INDIA_ID = 101;
export const UTTAR_PRADESH_ID = 4022;
const snapshot = JSON.parse(
  readFileSync(
    new URL("../data/india-geography.json", import.meta.url),
    "utf8",
  ),
);
const query = (connection, sql, values) =>
  new Promise((resolve, reject) =>
    connection.query(sql, values, (error, rows) =>
      error ? reject(error) : resolve(rows),
    ),
  );

// Insert only missing source IDs. Existing names, coordinates and local additions survive restarts.
export async function seedGeography() {
  const connection = await db.connectionManager.getConnection();
  const lockName =
    "kemisto-geo-" +
    createHash("sha256").update(db.config.database).digest("hex").slice(0, 32);
  let locked = false;
  try {
    const rows = await query(connection, "SELECT GET_LOCK(?, 30) AS acquired", [
      lockName,
    ]);
    if (Number(rows[0].acquired) !== 1)
      throw new Error("Geography initialization is busy. Retry startup.");
    locked = true;
    // These catalog tables are additive and safe to create on an existing installation.
    for (const model of [GeoCountry, GeoState, GeoCity]) await model.sync();
    return await db.transaction(async (transaction) => {
      const counts = {};
      for (const [key, model] of [
        ["countries", GeoCountry],
        ["states", GeoState],
        ["cities", GeoCity],
      ]) {
        const existing = new Set(
          (
            await model.findAll({ attributes: ["id"], raw: true, transaction })
          ).map((row) => row.id),
        );
        const missing = snapshot[key].filter((row) => !existing.has(row.id));
        for (let i = 0; i < missing.length; i += 500)
          await model.bulkCreate(missing.slice(i, i + 500), {
            transaction,
            validate: true,
          });
        counts[key] = missing.length;
      }
      return counts;
    });
  } finally {
    if (locked)
      await query(connection, "SELECT RELEASE_LOCK(?)", [lockName]).catch(
        () => {},
      );
    await db.connectionManager.releaseConnection(connection);
  }
}
export async function partnerLocations() {
  const [country, state, cities] = await Promise.all([
    GeoCountry.findByPk(INDIA_ID, { attributes: ["id", "name", "iso2"] }),
    GeoState.findOne({
      where: { id: UTTAR_PRADESH_ID, countryId: INDIA_ID },
      attributes: ["id", "name", "countryId"],
    }),
    GeoCity.findAll({
      where: { countryId: INDIA_ID, stateId: UTTAR_PRADESH_ID },
      attributes: ["id", "name"],
      order: [
        ["name", "ASC"],
        ["id", "ASC"],
      ],
    }),
  ]);
  if (!country || !state || !cities.length)
    throw new Error("Partner locations have not been initialized.");
  return { country, state, cities };
}
