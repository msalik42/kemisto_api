import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

test(
  "MySQL nearby search orders real distances, excludes hidden/out-of-stock stores and supports missing map pins",
  { skip: process.env.RUN_SEARCH_DB_TESTS !== "true" },
  async () => {
    const { default: db } = await import("../src/config/database.js");
    const { Business, Pharmacy, Medicine } =
      await import("../src/models/index.js");
    const { searchMedicines } =
      await import("../src/services/medicine-search.service.js");
    const transaction = await db.transaction();
    const token = randomBytes(6).toString("hex"),
      q = "search-check-" + token;
    try {
      const business = await Business.create(
        { name: "Temporary search verification" },
        { transaction },
      );
      const variants = [
        ["near", { latitude: 18.52, longitude: 73.85 }, true, false, 10],
        ["far", { latitude: 18.64, longitude: 73.85 }, true, false, 10],
        ["unmapped", null, true, false, 10],
        ["hidden", { latitude: 18.52, longitude: 73.85 }, false, false, 10],
        ["suspended", { latitude: 18.52, longitude: 73.85 }, true, true, 10],
        ["empty", { latitude: 18.52, longitude: 73.85 }, true, false, 0],
      ];
      for (const [name, location, published, suspended, quantity] of variants) {
        const store = await Pharmacy.create(
          {
            name,
            slug: q + "-" + name,
            businessId: business.id,
            city: "SearchCheckTown",
            published,
            suspended,
            settings: { location },
          },
          { transaction },
        );
        await Medicine.create(
          {
            pharmacyId: store.id,
            name: q + " tablets",
            sku: "CHECK",
            pack: "10 tablets",
            quantity,
            price: 20,
          },
          { transaction },
        );
      }
      const nearby = await searchMedicines(
        { q, latitude: 18.52, longitude: 73.85, radiusKm: 10 },
        transaction,
      );
      assert.equal(nearby.total, 1);
      assert.equal(nearby.stores[0].name, "near");
      assert.equal(nearby.stores[0].distanceKm, 0);
      const wider = await searchMedicines(
        { q, latitude: 18.52, longitude: 73.85, radiusKm: 25 },
        transaction,
      );
      assert.deepEqual(
        wider.stores.map((store) => store.name),
        ["near", "far"],
      );
      assert(
        wider.stores[1].distanceKm > 13 && wider.stores[1].distanceKm < 14,
      );
      const city = await searchMedicines(
        { q, city: "SearchCheckTown" },
        transaction,
      );
      assert.equal(city.total, 3);
      assert(
        city.stores.some(
          (store) => store.name === "unmapped" && store.location === null,
        ),
      );
      assert(city.stores.every((store) => store.distanceKm === null));
      const literal = await searchMedicines({ q: "%_" + q }, transaction);
      assert.equal(literal.total, 0);
    } finally {
      // The entire fixture is uncommitted and invisible to other sessions.
      await transaction.rollback();
      await db.close();
    }
  },
);
