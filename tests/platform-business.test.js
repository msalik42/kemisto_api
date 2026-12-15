import test from "node:test";
import assert from "node:assert/strict";
import { createBusinessSchema } from "../src/utils/platformValidation.js";
import { verifyPassword, digest } from "../src/utils/password.js";

const input = {
  pharmacyName: "New Pharmacy",
  slug: "new-pharmacy",
  ownerName: "Test Owner",
  ownerEmail: "Owner@Example.test",
  phone: "9876543210",
  city: "Pune",
  plan: "Kemisto Complete",
  accessMethod: "invite",
};
const actor = { id: 11, email: "platform@example.test", active: true };
const context = { realm: "platform", actor };
test("platform provisioning validates phone, address, owner access and forbids privilege fields", () => {
  const value = createBusinessSchema.parse(input);
  assert.equal(value.ownerEmail, "owner@example.test");
  assert.equal(value.phone, "+919876543210");
  for (const patch of [
    { role: "Superadmin" },
    { phoneVerifiedAt: new Date() },
    { firebaseUid: "spoofed" },
    { slug: "admin" },
    { accessMethod: "password", password: "short" },
    { phone: "not-a-phone" },
    { plan: "Free" },
    { password: "not-allowed-on-invite" },
  ])
    assert(!createBusinessSchema.safeParse({ ...input, ...patch }).success);
});
async function fixture(t) {
  process.env.DB_NAME ||= "unused_platform_business_test";
  process.env.DB_USER ||= "unused";
  process.env.DB_PASS ||= "unused";
  const previous = {
    ADMIN_ORIGIN: process.env.ADMIN_ORIGIN,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_FROM: process.env.SMTP_FROM,
  };
  process.env.ADMIN_ORIGIN = "https://admin.kemisto.test";
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_FROM;
  t.after(() => {
    for (const [key, value] of Object.entries(previous))
      value === undefined
        ? delete process.env[key]
        : (process.env[key] = value);
  });
  const models = await import("../src/models/index.js");
  const { default: db } = await import("../src/config/database.js");
  const { createBusinessAccount } =
    await import("../src/services/platform-business.service.js");
  const state = {
    existingEmail: false,
    existingSlug: false,
    committed: false,
    rolledBack: false,
    writes: [],
    failModel: "",
  };
  const transaction = { LOCK: { UPDATE: "UPDATE" } };
  t.mock.method(db, "transaction", async (action) => {
    try {
      const result = await action(transaction);
      state.committed = true;
      return result;
    } catch (error) {
      state.rolledBack = true;
      throw error;
    }
  });
  for (const name of [
    "Business",
    "Pharmacy",
    "User",
    "AuditEvent",
    "AccountToken",
    "MailMessage",
  ]) {
    t.mock.method(models[name], "create", async (data, options) => {
      assert.equal(options.transaction, transaction);
      state.writes.push({ model: name, data });
      if (state.failModel === name)
        throw new Error("mock database write failed");
      return { id: state.writes.length, ...data };
    });
  }
  t.mock.method(models.User, "findOne", async ({ transaction: tx }) => {
    assert.equal(tx, transaction);
    return state.existingEmail ? { id: 55 } : null;
  });
  t.mock.method(models.Pharmacy, "findOne", async ({ transaction: tx }) => {
    assert.equal(tx, transaction);
    return state.existingSlug ? { id: 55 } : null;
  });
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
    t.mock.method(models[name], "findAll", async ({ transaction: tx }) => {
      assert.equal(tx, transaction);
      return [];
    });
  for (const name of ["PlatformAdmin", "Session", "PlatformSession"])
    t.mock.method(models[name], "create", () => {
      throw new Error(
        "Provisioning must not create platform accounts or login sessions",
      );
    });
  return { createBusinessAccount, models, state };
}
test("superadmin creates an invited owner, draft pharmacy and one-time business setup link atomically", async (t) => {
  const { createBusinessAccount, state } = await fixture(t);
  const result = await createBusinessAccount(input, context);
  const record = (name) => state.writes.find((row) => row.model === name).data;
  assert(state.committed);
  assert.equal(record("User").role, "Owner");
  assert.equal(record("User").status, "Invited");
  assert.equal(record("User").phoneVerifiedAt, null);
  assert.equal(record("User").whatsappConsentAt, null);
  assert.equal(record("Pharmacy").published, false);
  assert.equal(record("Pharmacy").email, "");
  assert.equal(record("Pharmacy").settings.plan, "Kemisto Complete");
  assert.equal(record("User").businessId, record("Pharmacy").businessId);
  assert.equal(result.created.ownerEmail, "owner@example.test");
  assert.equal(result.created.emailDeliveryConfigured, false);
  const link = new URL(result.created.setupLink);
  assert.equal(link.origin, "https://admin.kemisto.test");
  assert.equal(link.pathname, "/recovery");
  assert.equal(link.searchParams.get("purpose"), "invite");
  assert.equal(
    record("AccountToken").tokenHash,
    digest(link.searchParams.get("token")),
  );
  assert.equal(record("AccountToken").realm, "business");
  assert(record("MailMessage").body.includes(result.created.setupLink));
  assert(
    !JSON.stringify(record("AuditEvent")).includes(
      link.searchParams.get("token"),
    ),
  );
  assert(!("passwordHash" in result.created));
});
test("initial-password provisioning creates an active owner without emailing or returning a password", async (t) => {
  const { createBusinessAccount, state } = await fixture(t);
  const password = "test-owner-password-123";
  const result = await createBusinessAccount(
    { ...input, accessMethod: "password", password },
    context,
  );
  const owner = state.writes.find((row) => row.model === "User").data;
  assert.equal(owner.status, "Active");
  assert(await verifyPassword(password, owner.passwordHash));
  assert(!JSON.stringify(result).includes(password));
  assert(
    !state.writes.some((row) =>
      ["MailMessage", "AccountToken"].includes(row.model),
    ),
  );
  assert.equal(result.created.loginUrl, "https://admin.kemisto.test/login");
  assert.equal(result.created.setupLink, undefined);
});
test("business admins and inactive platform accounts cannot provision owners", async (t) => {
  const { createBusinessAccount, state } = await fixture(t);
  for (const denied of [
    { realm: "business", actor },
    { realm: "platform", actor: { ...actor, active: false } },
    { realm: "platform", actor: null },
  ])
    await assert.rejects(
      createBusinessAccount(input, denied),
      (error) => error.status === 403,
    );
  assert.equal(state.writes.length, 0);
});
test("duplicate owner emails and occupied subdomains do not create partial businesses", async (t) => {
  const { createBusinessAccount, state } = await fixture(t);
  state.existingEmail = true;
  await assert.rejects(
    createBusinessAccount(input, context),
    (error) => error.status === 409,
  );
  state.existingEmail = false;
  state.existingSlug = true;
  await assert.rejects(
    createBusinessAccount(input, context),
    (error) => error.status === 409,
  );
  assert.equal(state.writes.length, 0);
});
test("invitation persistence failure propagates through the business creation transaction", async (t) => {
  const { createBusinessAccount, state } = await fixture(t);
  state.failModel = "MailMessage";
  await assert.rejects(
    createBusinessAccount(input, context),
    /mock database write failed/,
  );
  assert(state.rolledBack);
  assert(!state.committed);
});
test("business session cookies cannot authenticate the platform provisioning realm", async (t) => {
  const { models } = await fixture(t);
  const { requireSession } = await import("../src/config/authenticate.js");
  const { cookieName } = await import("../src/config/session.js");
  const lookup = t.mock.method(models.PlatformSession, "findOne", () => {
    throw new Error(
      "Wrong cookie must be rejected before querying platform sessions",
    );
  });
  await assert.rejects(
    requireSession("platform")(
      { get: () => cookieName + "=" + "a".repeat(64) },
      {},
      () => {},
    ),
    (error) => error.status === 401,
  );
  assert.equal(lookup.mock.callCount(), 0);
});
