import test from "node:test";
import assert from "node:assert/strict";
process.env.DB_NAME ||= "unused_limits_test";
process.env.DB_USER ||= "unused";
process.env.DB_PASS ||= "unused";
const { default: db } = await import("../src/config/database.js");
const models = await import("../src/models/index.js");
const { storeLimitSchema, changeBusinessStoreLimit, branchContactMessage } =
  await import("../src/services/business-limits.service.js");
const { applyBusinessCommands } =
  await import("../src/services/workspace.service.js");
const owner = {
  id: 1,
  email: "owner@example.test",
  role: "Owner",
  businessId: 17,
};
const platform = {
  realm: "platform",
  actor: { id: 1, email: "superadmin@example.test", active: true },
};
const branch = (i) => ({
  kind: "store.create",
  data: { name: "Branch " + i, slug: "limit-test-" + i, city: "Lucknow" },
});
async function fixture(t) {
  const state = { count: 1, limit: 1, revision: 0, writes: [], audit: [] };
  const transaction = { LOCK: { UPDATE: "UPDATE" } };
  const business = {
    id: 17,
    get revision() {
      return state.revision;
    },
    get storeLimit() {
      return state.limit;
    },
    async update(input, opts) {
      assert.equal(opts.transaction, transaction);
      state.limit = input.storeLimit;
    },
    async increment(key) {
      assert.equal(key, "revision");
      state.revision++;
    },
  };
  t.mock.method(db, "transaction", async (action) => {
    const before = structuredClone(state);
    try {
      return await action(transaction);
    } catch (e) {
      Object.assign(state, before);
      throw e;
    }
  });
  t.mock.method(models.Business, "findByPk", async (id, opts) => {
    assert.equal(String(id), "17");
    if (opts.lock) assert.equal(opts.lock, transaction.LOCK.UPDATE);
    return business;
  });
  t.mock.method(models.Pharmacy, "count", async (opts) => {
    assert.deepEqual(opts.where, { businessId: 17 });
    assert.equal(opts.transaction, transaction);
    return state.count;
  });
  t.mock.method(models.Pharmacy, "create", async (input, opts) => {
    assert.equal(opts.transaction, transaction);
    state.count++;
    state.writes.push(input);
    return { id: state.count, ...input };
  });
  t.mock.method(models.Pharmacy, "findOne", async () => ({
    id: 18,
    businessId: 17,
  }));
  t.mock.method(models.AuditEvent, "create", async (input) =>
    state.audit.push(input),
  );
  for (const name of [
    "Business",
    "Pharmacy",
    "Medicine",
    "Licence",
    "Pharmacist",
    "User",
    "SupportTicket",
    "Invoice",
    "AuditEvent",
  ])
    t.mock.method(models[name], "findAll", async () => []);
  return { state, transaction };
}
test("new businesses default to one store, and limits must be positive bounded integers", () => {
  assert.equal(models.Business.rawAttributes.storeLimit.defaultValue, 1);
  assert(storeLimitSchema.safeParse({ storeLimit: 1 }).success);
  for (const value of [0, -1, 1.5, 1001, "2", null])
    assert(!storeLimitSchema.safeParse({ storeLimit: value }).success);
  assert(
    !storeLimitSchema.safeParse({ storeLimit: 2, businessId: 55 }).success,
  );
});
test("the original store fills the default allowance and rejection includes the support details", async (t) => {
  const { state } = await fixture(t);
  await assert.rejects(
    applyBusinessCommands(owner, { revision: 0, operations: [branch(1)] }),
    (error) => error.status === 403 && error.message === branchContactMessage,
  );
  assert.equal(state.count, 1);
  assert.equal(state.writes.length, 0);
  for (const text of ["contact@kemisto.com", "+917007030885", "kemisto.com"])
    assert(branchContactMessage.includes(text));
});
test("an approved allowance permits only the remaining stores, including every creation in a batch", async (t) => {
  const { state } = await fixture(t);
  state.limit = 3;
  await applyBusinessCommands(owner, {
    revision: 0,
    operations: [branch(1), branch(2)],
  });
  assert.equal(state.count, 3);
  assert.equal(state.revision, 1);
  await assert.rejects(
    applyBusinessCommands(owner, { revision: 1, operations: [branch(3)] }),
    (e) => e.status === 403,
  );
  assert.equal(state.count, 3);
});
test("exceeding the allowance rolls back the whole multi-branch batch", async (t) => {
  const { state } = await fixture(t);
  state.limit = 2;
  await assert.rejects(
    applyBusinessCommands(owner, {
      revision: 0,
      operations: [branch(1), branch(2)],
    }),
    (e) => e.status === 403,
  );
  assert.equal(state.count, 1);
  assert.equal(state.writes.length, 0);
  assert.equal(state.revision, 0);
});
test("business clients cannot inject their own allowance, and managers cannot create stores", async (t) => {
  const { state } = await fixture(t);
  state.limit = 10;
  await assert.rejects(
    applyBusinessCommands(owner, {
      revision: 0,
      operations: [
        { ...branch(1), data: { ...branch(1).data, storeLimit: 100 } },
      ],
    }),
  );
  await assert.rejects(
    applyBusinessCommands(
      { ...owner, role: "Manager" },
      { revision: 0, operations: [branch(1)] },
    ),
    (e) => e.status === 403,
  );
  assert.equal(state.writes.length, 0);
});
test("only an active Superadmin may change allowances and stale reviews cannot overwrite them", async (t) => {
  const { state, transaction } = await fixture(t);
  for (const context of [
    { realm: "business", actor: { ...owner, active: true } },
    { realm: "platform", actor: { id: 1, active: false } },
  ])
    await assert.rejects(
      changeBusinessStoreLimit(
        "17",
        { storeLimit: 3 },
        "0",
        context,
        transaction,
      ),
      (e) => e.status === 403,
    );
  await changeBusinessStoreLimit(
    "17",
    { storeLimit: 3 },
    "0",
    platform,
    transaction,
  );
  assert.equal(state.limit, 3);
  assert.equal(state.revision, 1);
  assert.match(state.audit[0].action, /from 1 to 3/);
  await assert.rejects(
    changeBusinessStoreLimit(
      "17",
      { storeLimit: 4 },
      "0",
      platform,
      transaction,
    ),
    (e) => e.status === 409,
  );
  assert.equal(state.limit, 3);
  await changeBusinessStoreLimit(
    "17",
    { storeLimit: 1 },
    "1",
    platform,
    transaction,
  );
  assert.equal(state.count, 1);
  assert.equal(state.limit, 1);
});
