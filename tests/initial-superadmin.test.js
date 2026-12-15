import test from "node:test";
import assert from "node:assert/strict";
import { verifyPassword } from "../src/utils/password.js";

async function fixture(t) {
  process.env.DB_NAME ||= "unused_seed_unit_test";
  process.env.DB_USER ||= "unused";
  process.env.DB_PASS ||= "unused";
  const keys = [
    "SUPERADMIN_EMAIL",
    "SUPERADMIN_PASSWORD",
    "SEED_SUPERADMIN",
    "SEED_INITIAL_DATA",
  ];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, {
    SUPERADMIN_EMAIL: "Superadmin@Example.test",
    SUPERADMIN_PASSWORD: "private-seed-test-password",
    SEED_SUPERADMIN: "true",
    SEED_INITIAL_DATA: "false",
  });
  t.after(() => {
    for (const key of keys)
      previous[key] === undefined
        ? delete process.env[key]
        : (process.env[key] = previous[key]);
  });
  const { default: db } = await import("../src/config/database.js");
  const { PlatformAdmin } = await import("../src/models/index.js");
  const { seedInitialSuperadmin } =
    await import("../src/services/initialSuperadmin.service.js");
  const state = {
    existing: false,
    countCalls: 0,
    raced: false,
    lockAvailable: true,
    released: false,
    unlocked: false,
    writes: [],
    fail: false,
  };
  const transaction = {};
  const connection = {
    query(sql, values, callback) {
      assert.equal(values.length, 1);
      assert(values[0].startsWith("kemisto-superadmin-"));
      if (sql.includes("GET_LOCK"))
        callback(null, [{ acquired: state.lockAvailable ? 1 : 0 }]);
      else {
        state.unlocked = true;
        callback(null, []);
      }
    },
  };
  const connected = t.mock.method(
    db.connectionManager,
    "getConnection",
    async () => connection,
  );
  t.mock.method(db.connectionManager, "releaseConnection", async (value) => {
    assert.equal(value, connection);
    state.released = true;
  });
  t.mock.method(db, "transaction", async (action) => action(transaction));
  t.mock.method(PlatformAdmin, "count", async () => {
    state.countCalls++;
    return state.existing || (state.raced && state.countCalls > 1) ? 1 : 0;
  });
  t.mock.method(PlatformAdmin, "create", async (data, options) => {
    assert.equal(options.transaction, transaction);
    if (state.fail) throw new Error("mock seed write failure");
    state.writes.push(data);
    state.existing = true;
    return data;
  });
  t.mock.method(PlatformAdmin, "update", () => {
    throw new Error("Seeding must never reset an existing account");
  });
  return { seedInitialSuperadmin, state, connected };
}
test("initialization can seed the configured Superadmin independently of demo business seeding", async (t) => {
  const { seedInitialSuperadmin, state } = await fixture(t);
  const result = await seedInitialSuperadmin();
  assert.equal(result.seeded, true);
  assert.equal(result.email, "superadmin@example.test");
  assert.equal(state.writes.length, 1);
  assert.equal(state.writes[0].active, true);
  assert(
    await verifyPassword(
      process.env.SUPERADMIN_PASSWORD,
      state.writes[0].passwordHash,
    ),
  );
  assert(!JSON.stringify(result).includes(process.env.SUPERADMIN_PASSWORD));
  assert(state.unlocked && state.released);
  assert.equal((await seedInitialSuperadmin()).reason, "superadmin-exists");
  assert.equal(state.writes.length, 1);
});
test("existing platform accounts are preserved even when configured credentials change", async (t) => {
  const { seedInitialSuperadmin, state, connected } = await fixture(t);
  state.existing = true;
  process.env.SUPERADMIN_PASSWORD = "changed";
  assert.equal((await seedInitialSuperadmin()).reason, "superadmin-exists");
  assert.equal(state.writes.length, 0);
  assert.equal(connected.mock.callCount(), 0);
});
test("disabled or unconfigured Superadmin seeding creates no account", async (t) => {
  const { seedInitialSuperadmin, state, connected } = await fixture(t);
  process.env.SEED_SUPERADMIN = "false";
  assert.equal((await seedInitialSuperadmin()).reason, "disabled");
  process.env.SEED_SUPERADMIN = "true";
  delete process.env.SUPERADMIN_PASSWORD;
  assert.equal(
    (await seedInitialSuperadmin()).reason,
    "credentials-not-configured",
  );
  assert.equal(state.writes.length, 0);
  assert.equal(connected.mock.callCount(), 0);
});
test("invalid seed credentials cannot create a Superadmin", async (t) => {
  const { seedInitialSuperadmin, state, connected } = await fixture(t);
  process.env.SUPERADMIN_PASSWORD = "short";
  await assert.rejects(seedInitialSuperadmin());
  assert.equal(state.writes.length, 0);
  assert.equal(connected.mock.callCount(), 0);
});
test("a concurrent initializer is rechecked after taking the database lock", async (t) => {
  const { seedInitialSuperadmin, state } = await fixture(t);
  state.raced = true;
  assert.equal((await seedInitialSuperadmin()).reason, "superadmin-exists");
  assert.equal(state.writes.length, 0);
  assert(state.released && state.unlocked);
});
test("seed failure and lock timeout release the dedicated database connection", async (t) => {
  const { seedInitialSuperadmin, state } = await fixture(t);
  state.fail = true;
  await assert.rejects(seedInitialSuperadmin(), /mock seed write failure/);
  assert(state.released && state.unlocked);
  state.lockAvailable = false;
  state.released = false;
  state.unlocked = false;
  await assert.rejects(seedInitialSuperadmin(), /lock is busy/);
  assert(state.released);
  assert(!state.unlocked);
});
