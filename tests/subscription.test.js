import test from "node:test";
import assert from "node:assert/strict";
import {
  subscriptionPlan,
  subscriptionRequestSubject,
} from "../src/config/subscription.js";
process.env.DB_NAME ||= "unused_subscription_test";
process.env.DB_USER ||= "unused";
process.env.DB_PASS ||= "unused";
const { default: db } = await import("../src/config/database.js");
const models = await import("../src/models/index.js");
const { applyBusinessCommands } =
  await import("../src/services/workspace.service.js");
const { storePatch } = await import("../src/utils/workspaceValidation.js");
const { createBusinessSchema } =
  await import("../src/utils/platformValidation.js");
test("one current plan matches the published registration, promotion and monthly branch renewal", () => {
  assert.equal(subscriptionPlan.name, "Kemisto Complete");
  assert.equal(subscriptionPlan.registrationFee, 500);
  assert.equal(subscriptionPlan.introductoryMonthly, 0);
  assert.equal(subscriptionPlan.introductoryMonths, 6);
  assert.equal(subscriptionPlan.renewalMonthly, 299);
  assert.equal(subscriptionPlan.promotionLimit, 1000);
  assert.equal(subscriptionPlan.features.length, 12);
  assert(!("renewalYearly" in subscriptionPlan));
  for (const plan of ["Starter", "Professional", "Business"])
    assert(!storePatch.safeParse({ plan }).success);
  assert(storePatch.safeParse({ plan: "Kemisto Complete" }).success);
});
async function fixture(t) {
  const state = { revision: 0, requests: [] };
  const transaction = { LOCK: { UPDATE: "UPDATE" } };
  const store = {
    id: 1,
    businessId: 2,
    name: "Test Pharmacy",
    slug: "test",
    recordRevision: 0,
    settings: { plan: "Starter" },
    async increment() {},
  };
  const business = {
    id: 2,
    name: "Test",
    storeLimit: 1,
    get revision() {
      return state.revision;
    },
    async increment() {
      state.revision++;
    },
  };
  t.mock.method(db, "transaction", async (fn) => fn(transaction));
  t.mock.method(models.Business, "findByPk", async () => business);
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
    t.mock.method(models[name], "findAll", async () =>
      name === "Business"
        ? [business]
        : name === "Pharmacy"
          ? [store]
          : name === "SupportTicket"
            ? state.requests
            : [],
    );
  t.mock.method(models.Pharmacy, "findOne", async () => store);
  t.mock.method(
    models.SupportTicket,
    "findOne",
    async () => state.requests[0] || null,
  );
  t.mock.method(models.SupportTicket, "create", async (data) => {
    state.requests.push({ id: 9, ...data });
  });
  t.mock.method(models.AuditEvent, "create", async () => {});
  t.mock.method(models.Invoice, "create", () =>
    assert.fail(
      "Activation requests must never collect payment or create an invoice",
    ),
  );
  return state;
}
const owner = {
  id: 1,
  businessId: 2,
  role: "Owner",
  email: "owner@example.test",
};
const command = (revision) => ({
  revision,
  operations: [{ kind: "subscription.request", storeId: "1", data: {} }],
});
test("an owner creates one business activation request and repeated requests do not duplicate it or charge money", async (t) => {
  const state = await fixture(t);
  const result = await applyBusinessCommands(owner, command(0));
  assert.equal(result.data.subscriptionPlan.name, "Kemisto Complete");
  assert.equal(result.data.stores[0].plan, "Kemisto Complete");
  assert.equal(state.requests.length, 1);
  assert.equal(state.requests[0].subject, subscriptionRequestSubject);
  assert.match(state.requests[0].message, /No payment has been collected/);
  assert.match(state.requests[0].message, /registration INR 500 per branch/);
  assert.match(state.requests[0].message, /INR 0 for the first 6 months/);
  assert.match(
    state.requests[0].message,
    /from month 7 INR 299 per month per branch/,
  );
  await applyBusinessCommands(owner, command(1));
  assert.equal(state.requests.length, 1);
});
test("managers cannot request activation or forge prices through the subscription or support flow", async (t) => {
  const state = await fixture(t);
  await assert.rejects(
    applyBusinessCommands({ ...owner, role: "Manager" }, command(0)),
    (e) => e.status === 403,
  );
  await assert.rejects(
    applyBusinessCommands(owner, {
      revision: 0,
      operations: [
        {
          kind: "subscription.request",
          storeId: "1",
          data: { registrationFee: 1 },
        },
      ],
    }),
    (e) => e.status === 422,
  );
  await assert.rejects(
    applyBusinessCommands(
      { ...owner, role: "Manager" },
      {
        revision: 0,
        operations: [
          {
            kind: "ticket.create",
            storeId: "1",
            data: {
              subject: subscriptionRequestSubject,
              message: "Fake activation",
            },
          },
        ],
      },
    ),
    (e) => e.status === 422,
  );
  assert.equal(state.requests.length, 0);
});
