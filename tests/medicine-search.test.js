import test from "node:test";
import assert from "node:assert/strict";
import {
  medicineSearchSchema,
  literalPattern,
  pharmacySearchUrl,
} from "../src/utils/medicineSearch.js";

test("medicine searches require a bounded term and complete valid coordinates", () => {
  assert.equal(
    medicineSearchSchema.parse({ q: "  Para   cetamol " }).q,
    "Para cetamol",
  );
  assert.equal(
    medicineSearchSchema.parse({ q: "ORS", latitude: 0, longitude: 0 })
      .latitude,
    0,
  );
  for (const body of [
    { q: "a" },
    { q: "x".repeat(101) },
    { q: "bad\nterm" },
    { q: "ORS", latitude: 12 },
    { q: "ORS", longitude: 20 },
    { q: "ORS", latitude: 91, longitude: 0 },
    { q: "ORS", latitude: NaN, longitude: 0 },
    { q: "ORS", radiusKm: 100000 },
    { q: "ORS", page: -1 },
    { q: "ORS", published: false },
  ])
    assert(!medicineSearchSchema.safeParse(body).success);
});
test("SQL patterns treat percent, underscore and the escape marker literally", () => {
  assert.equal(literalPattern("50%_a=b"), "%50=%=_a==b%");
  assert.equal(literalPattern("para'cetamol"), "%para'cetamol%");
});
test("pharmacy result links preserve the configured subdomain port and encode the medicine", (t) => {
  const previous = {
    BASE_DOMAIN: process.env.BASE_DOMAIN,
    STOREFRONT_ORIGIN: process.env.STOREFRONT_ORIGIN,
  };
  t.after(() => {
    for (const [key, value] of Object.entries(previous))
      value === undefined
        ? delete process.env[key]
        : (process.env[key] = value);
  });
  process.env.BASE_DOMAIN = "localhost";
  process.env.STOREFRONT_ORIGIN = "http://localhost:3002";
  const url = new URL(pharmacySearchUrl("lifecare", "ORS & zinc"));
  assert.equal(url.host, "lifecare.localhost:3002");
  assert.equal(url.searchParams.get("q"), "ORS & zinc");
  assert.throws(() => pharmacySearchUrl("evil.test/path", "ORS"));
});
async function fixture(t, total = 1) {
  process.env.DB_NAME ||= "unused_medicine_search_test";
  process.env.DB_USER ||= "unused";
  process.env.DB_PASS ||= "unused";
  const { default: db } = await import("../src/config/database.js");
  const { searchMedicines } =
    await import("../src/services/medicine-search.service.js");
  const calls = [],
    transaction = {};
  t.mock.method(db, "transaction", async (action) => action(transaction));
  t.mock.method(db, "query", async (sql, options) => {
    assert.equal(options.transaction, transaction);
    calls.push({ sql, options });
    if (sql.includes("COUNT(*)")) return [{ total }];
    if (sql.includes("FROM pharmacies p"))
      return [
        {
          id: 1,
          slug: "test-store",
          name: "Test Store",
          address: "Market Road",
          city: "Pune",
          phone: "",
          stockUpdatedAt: null,
          distanceKm: options.replacements.latitude === null ? null : 0,
          latitude: 0,
          longitude: 0,
          sample: 0,
        },
      ];
    return [{ pharmacyId: 1, name: "ORS", pack: "1 sachet", price: "20.00" }];
  });
  return { searchMedicines, calls };
}
test("public search binds input, restricts published positive stock and returns no private inventory fields", async (t) => {
  const { searchMedicines, calls } = await fixture(t);
  const needle = "ORS'%_";
  const result = await searchMedicines({ q: needle, city: "Pune" });
  assert.equal(result.mode, "city");
  assert.equal(result.stores[0].distanceKm, null);
  for (const { sql } of calls) assert(!sql.includes(needle));
  assert(calls[0].sql.includes("p.published = 1"));
  assert(calls[0].sql.includes("p.suspended = 0"));
  assert(calls[0].sql.includes("m.quantity > 0"));
  assert.equal(calls[0].options.replacements.medicine, literalPattern(needle));
  assert(!("id" in result.stores[0]));
  for (const key of ["quantity", "sku", "pharmacyId", "businessId"])
    assert(!(key in result.stores[0].medicines[0]));
});
test("nearby search accepts zero coordinates and uses distance sorting and bounded pagination", async (t) => {
  const { searchMedicines, calls } = await fixture(t, 30);
  const result = await searchMedicines({
    q: "ORS",
    latitude: 0,
    longitude: 0,
    radiusKm: 25,
    page: 2,
  });
  assert.equal(result.mode, "nearby");
  assert.equal(result.stores[0].distanceKm, 0);
  assert(calls[1].sql.includes("distanceKm ASC"));
  assert.equal(calls[1].options.replacements.offset, 8);
  assert.equal(calls[1].options.replacements.limit, 8);
  assert.equal(calls[1].options.replacements.radiusKm, 25);
});
test("empty searches do not query store or medicine details", async (t) => {
  const { searchMedicines, calls } = await fixture(t, 0);
  const result = await searchMedicines({ q: "not-found" });
  assert.equal(calls.length, 1);
  assert.equal(result.total, 0);
  assert.deepEqual(result.stores, []);
});
