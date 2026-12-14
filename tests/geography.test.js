import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const snapshot = JSON.parse(
  readFileSync(
    new URL("../src/data/india-geography.json", import.meta.url),
    "utf8",
  ),
);
test("geography snapshot contains only India with intact state/city relationships", () => {
  assert.deepEqual(
    snapshot.countries.map((r) => [r.id, r.iso2]),
    [[101, "IN"]],
  );
  assert.equal(snapshot.states.length, 36);
  assert.equal(snapshot.cities.length, 4199);
  const states = new Set(snapshot.states.map((r) => r.id));
  for (const rows of [snapshot.countries, snapshot.states, snapshot.cities])
    assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
  assert(snapshot.states.every((r) => r.countryId === 101));
  assert(
    snapshot.cities.every((r) => r.countryId === 101 && states.has(r.stateId)),
  );
  assert.equal(
    snapshot.states.find((r) => r.id === 4022).name,
    "Uttar Pradesh",
  );
  assert.equal(snapshot.cities.filter((r) => r.stateId === 4022).length, 618);
});
async function fixture(t) {
  process.env.DB_NAME ||= "unused_geo_test";
  process.env.DB_USER ||= "unused";
  process.env.DB_PASS ||= "unused";
  const { default: db } = await import("../src/config/database.js");
  const { GeoCountry, GeoState, GeoCity } =
    await import("../src/models/Geography.js");
  const { seedGeography } =
    await import("../src/services/geography.service.js");
  const state = {
    rows: new Map(),
    inserts: [],
    released: false,
    unlocked: false,
    available: true,
    fail: false,
  };
  const connection = {
    query(sql, args, done) {
      assert(args[0].startsWith("kemisto-geo-"));
      if (sql.includes("GET_LOCK"))
        done(null, [{ acquired: state.available ? 1 : 0 }]);
      else {
        state.unlocked = true;
        done(null, []);
      }
    },
  };
  t.mock.method(db.connectionManager, "getConnection", async () => connection);
  t.mock.method(db.connectionManager, "releaseConnection", async () => {
    state.released = true;
  });
  const transaction = {};
  t.mock.method(db, "transaction", async (action) => action(transaction));
  for (const [key, model] of [
    ["countries", GeoCountry],
    ["states", GeoState],
    ["cities", GeoCity],
  ]) {
    state.rows.set(key, new Map());
    t.mock.method(model, "sync", async () => {});
    t.mock.method(model, "findAll", async (options) => {
      assert.equal(options.transaction, transaction);
      return [...state.rows.get(key).values()];
    });
    t.mock.method(model, "bulkCreate", async (rows, options) => {
      assert.equal(options.transaction, transaction);
      assert(rows.length <= 500);
      if (state.fail) throw Error("seed write failure");
      state.inserts.push(...rows);
      for (const row of rows) state.rows.get(key).set(row.id, row);
    });
    t.mock.method(model, "update", () => {
      throw Error("Existing geography must never be overwritten");
    });
  }
  return { state, seedGeography };
}
test("startup fills empty geography, repeats safely and restores a missing city without touching edits", async (t) => {
  const { state, seedGeography } = await fixture(t);
  assert.deepEqual(await seedGeography(), {
    countries: 1,
    states: 36,
    cities: 4199,
  });
  const first = state.rows.get("cities").values().next().value;
  state.rows
    .get("cities")
    .set(first.id, { ...first, name: "Local corrected name" });
  assert.deepEqual(await seedGeography(), {
    countries: 0,
    states: 0,
    cities: 0,
  });
  const removed = snapshot.cities.find((r) => r.id !== first.id);
  state.rows.get("cities").delete(removed.id);
  assert.deepEqual(await seedGeography(), {
    countries: 0,
    states: 0,
    cities: 1,
  });
  assert.equal(
    state.rows.get("cities").get(first.id).name,
    "Local corrected name",
  );
  assert(state.released && state.unlocked);
});
test("seed errors and unavailable locks release the connection", async (t) => {
  const { state, seedGeography } = await fixture(t);
  state.fail = true;
  await assert.rejects(seedGeography(), /seed write failure/);
  assert(state.released && state.unlocked);
  state.available = false;
  state.released = false;
  state.unlocked = false;
  await assert.rejects(seedGeography(), /busy/);
  assert(state.released && !state.unlocked);
});
