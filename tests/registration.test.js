import test from "node:test";
import assert from "node:assert/strict";
import {
  normalisePhone,
  matchesOtp,
  otpDigest,
} from "../src/utils/registrationOtp.js";
import {
  registration,
  googleRegistrationWithoutOtp,
} from "../src/utils/validation.js";
import { sendRegistrationOtp } from "../src/services/whatsapp.service.js";
import { firebaseIdentity } from "../src/services/firebase.service.js";

const input = {
  name: "Test Pharmacy",
  email: "owner@example.test",
  phone: "9876543210",
  slug: "test-pharmacy",
  password: "a-long-test-password",
  whatsappConsent: true,
};
test("registration requires a valid phone and WhatsApp consent", () => {
  assert.equal(normalisePhone("98765 43210"), "+919876543210");
  assert.equal(normalisePhone("919876543210"), "+919876543210");
  assert.equal(normalisePhone("+44 7700 900123"), "+447700900123");
  assert.equal(normalisePhone("not a number"), null);
  assert.equal(registration.parse(input).phone, "+919876543210");
  assert(!registration.safeParse({ ...input, phone: "invalid" }).success);
  assert(!registration.safeParse({ ...input, whatsappConsent: false }).success);
  assert(!registration.safeParse({ ...input, slug: "admin" }).success);
});
test("OTP hashes bind codes to their challenge and server secret", () => {
  const hash = otpDigest("a", "123456", "a-private-test-secret");
  assert(matchesOtp("a", "123456", hash, "a-private-test-secret"));
  assert(!matchesOtp("b", "123456", hash, "a-private-test-secret"));
  assert(!matchesOtp("a", "123456", hash, "another-private-secret"));
  assert(!matchesOtp("a", "12345", hash, "a-private-test-secret"));
});

test("Google signup accepts only Indian mobile numbers and does not require WhatsApp consent", () => {
  const body = {
    name: "Pharmacy",
    slug: "test-india",
    idToken: "a".repeat(120),
  };
  for (const phone of ["9876543210", "+91 98765 43210", "919876543210"])
    assert.equal(
      googleRegistrationWithoutOtp.parse({ ...body, phone }).phone,
      "+919876543210",
    );
  for (const phone of [
    "+44 7700 900123",
    "1234567890",
    "+915123456789",
    "987654321",
    "98765432100",
    "invalid",
  ])
    assert(!googleRegistrationWithoutOtp.safeParse({ ...body, phone }).success);
});
async function fixture(t) {
  process.env.DB_NAME ||=
    process.env.TEST_DB_NAME || "unused_registration_unit_test";
  process.env.DB_USER ||= "unused";
  process.env.DB_PASS ||= "unused";
  const keys = [
    "REGISTRATION_PHONE_OTP_ENABLED",
    "REGISTRATION_OTP_SECRET",
    "WHATSAPP_OTP_DELIVERY_URL",
    "WHATSAPP_OTP_DELIVERY_TOKEN",
  ];
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, {
    REGISTRATION_PHONE_OTP_ENABLED: "true",
    REGISTRATION_OTP_SECRET: "unit-test-secret-that-is-at-least-32-characters",
    WHATSAPP_OTP_DELIVERY_URL: "https://delivery.example.test/otp",
    WHATSAPP_OTP_DELIVERY_TOKEN: "private-unit-test-token",
  });
  t.after(() => {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
  const models = await import("../src/models/index.js"),
    { default: db } = await import("../src/config/database.js");
  const service = await import("../src/services/registration.service.js");
  const state = {
    challenge: null,
    deliveries: [],
    accounts: 0,
    businesses: 0,
    sessions: 0,
    taken: false,
    queries: 0,
  };
  t.mock.method(db, "transaction", async (action) =>
    action({ LOCK: { UPDATE: "UPDATE" } }),
  );
  t.mock.method(models.Pharmacy, "findOne", async () => {
    state.queries++;
    return state.taken ? { id: 99 } : null;
  });
  t.mock.method(models.User, "findOne", async () => null);
  t.mock.method(
    models.RegistrationChallenge,
    "findOne",
    async () => state.challenge,
  );
  t.mock.method(models.RegistrationChallenge, "findByPk", async (id) =>
    state.challenge?.id === id ? state.challenge : null,
  );
  t.mock.method(models.RegistrationChallenge, "destroy", async () => 0);
  t.mock.method(models.RegistrationChallenge, "create", async (data) => {
    const row = {
      ...data,
      createdAt: new Date(),
      async update(patch) {
        Object.assign(this, patch);
        return this;
      },
      async destroy() {
        state.challenge = null;
      },
    };
    state.challenge = row;
    return row;
  });
  t.mock.method(models.Business, "create", async () => {
    state.businesses++;
    return { id: 1 };
  });
  t.mock.method(models.Pharmacy, "create", async (data) => ({
    id: 1,
    ...data,
  }));
  t.mock.method(models.User, "create", async (data) => {
    state.accounts++;
    return { id: 1, ...data };
  });
  t.mock.method(models.Session, "create", async () => {
    state.sessions++;
    return {};
  });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(String(url), "https://delivery.example.test/otp");
    state.deliveries.push(JSON.parse(options.body));
    return Response.json({ accepted: true, messageId: "mock-message" });
  });
  return { ...service, state, models };
}

test("disabled OTP creates a business-only account and session without marking the phone verified or sending a code", async (t) => {
  const { state } = await fixture(t);
  process.env.REGISTRATION_PHONE_OTP_ENABLED = "false";
  delete process.env.WHATSAPP_OTP_DELIVERY_URL;
  delete process.env.WHATSAPP_OTP_DELIVERY_TOKEN;
  delete process.env.REGISTRATION_OTP_SECRET;
  const { start } =
    await import("../src/controllers/RegistrationController.js");
  const { whatsappConsent, ...body } = input;
  const response = {
    statusCode: 0,
    body: null,
    cookies: [],
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    cookie(...args) {
      this.cookies.push(args);
      return this;
    },
  };
  let saved;
  t.mock.method(
    (await import("../src/models/index.js")).User,
    "create",
    async (data) => {
      state.accounts++;
      saved = { id: 1, ...data };
      return saved;
    },
  );
  await start({ body }, response);
  assert.equal(response.statusCode, 201);
  assert.equal(response.body.registrationComplete, true);
  assert.equal(response.body.role, "Owner");
  assert.equal(response.cookies.length, 1);
  assert.equal(response.cookies[0][2].httpOnly, true);
  assert(!response.cookies[0][0].includes("platform"));
  assert(!("token" in response.body));
  assert.equal(saved.phone, "+919876543210");
  assert.equal(saved.phoneVerifiedAt, null);
  assert.equal(saved.whatsappConsentAt, null);
  assert(saved.passwordHash.startsWith("scrypt$"));
  assert.equal(state.accounts, 1);
  assert.equal(state.businesses, 1);
  assert.equal(state.sessions, 1);
  assert.equal(state.challenge, null);
  assert.equal(state.deliveries.length, 0);
});

test("OTP bypass retains Google identity verification and cannot be enabled by request data", async (t) => {
  const { beginRegistration, state } = await fixture(t);
  const { email, password, whatsappConsent, ...details } = input;
  await assert.rejects(beginRegistration({ ...input, skipOtp: true }));
  process.env.REGISTRATION_PHONE_OTP_ENABLED = "false";
  t.mock.method(firebaseIdentity, "verify", async () => ({
    uid: "verified-google",
    email: "google@example.test",
  }));
  const result = await beginRegistration({
    ...details,
    idToken: "a".repeat(120),
  });
  assert.equal(result.user.firebaseUid, "verified-google");
  assert.equal(result.user.email, "google@example.test");
  assert.equal(result.user.phoneVerifiedAt, null);
  assert.equal(result.user.whatsappConsentAt, null);
  assert.equal(state.deliveries.length, 0);
  t.mock.method(firebaseIdentity, "verify", async () => {
    throw Object.assign(new Error("Invalid token"), { status: 401 });
  });
  await assert.rejects(
    beginRegistration({ ...details, idToken: "a".repeat(120) }),
    (e) => e.status === 401,
  );
  assert.equal(state.accounts, 1);
});

test("OTP bypass rejects invalid phones, occupied addresses and stale verification endpoints", async (t) => {
  const { beginRegistration, finishRegistration, resendRegistration, state } =
    await fixture(t);
  process.env.REGISTRATION_PHONE_OTP_ENABLED = "false";
  await assert.rejects(beginRegistration({ ...input, phone: "invalid" }));
  state.taken = true;
  await assert.rejects(beginRegistration(input), (e) => e.status === 409);
  await assert.rejects(
    finishRegistration("a".repeat(64), "123456"),
    (e) => e.status === 409,
  );
  await assert.rejects(
    resendRegistration("a".repeat(64)),
    (e) => e.status === 409,
  );
  assert.equal(state.accounts, 0);
  assert.equal(state.deliveries.length, 0);
});

test("only an explicit server false setting disables OTP; options reflect the server mode", async (t) => {
  await fixture(t);
  const { phoneOtpRequired } = await import("../src/config/registration.js");
  delete process.env.REGISTRATION_PHONE_OTP_ENABLED;
  assert.equal(phoneOtpRequired(), true);
  process.env.REGISTRATION_PHONE_OTP_ENABLED = "0";
  assert.equal(phoneOtpRequired(), true);
  process.env.REGISTRATION_PHONE_OTP_ENABLED = "false";
  assert.equal(phoneOtpRequired(), false);
  const { options } =
    await import("../src/controllers/RegistrationController.js");
  const res = {
    set() {
      return this;
    },
    json(body) {
      assert.deepEqual(body, { phoneOtpRequired: false });
    },
  };
  await options({}, res);
});
test("no account or session exists until the WhatsApp OTP is verified, and codes cannot be replayed", async (t) => {
  const { beginRegistration, finishRegistration, state } = await fixture(t);
  const started = await beginRegistration(input),
    code = state.deliveries[0].code;
  assert.equal(state.accounts, 0);
  assert.equal(state.sessions, 0);
  assert.match(code, /^\d{6}$/);
  assert(!("code" in started));
  assert(!("otp" in started));
  assert(!("otpHash" in started));
  assert.notEqual(state.challenge.otpHash, code);
  assert(!state.challenge.passwordHash.includes(input.password));
  const verified = await finishRegistration(started.challengeId, code);
  assert.equal(verified.user.phone, "+919876543210");
  assert.equal(verified.user.role, "Owner");
  assert(verified.user.phoneVerifiedAt);
  assert(verified.user.whatsappConsentAt);
  assert.equal(state.accounts, 1);
  assert.equal(state.sessions, 1);
  assert.equal(state.challenge.passwordHash, "");
  await assert.rejects(
    finishRegistration(started.challengeId, code),
    (error) => error.status === 410,
  );
  assert.equal(state.accounts, 1);
});
test("Google registration verifies identity but saves an unverified Indian phone without WhatsApp OTP", async (t) => {
  const { beginRegistration, finishRegistration, state } = await fixture(t);
  t.mock.method(firebaseIdentity, "verify", async () => ({
    uid: "verified-google-user",
    email: "verified@example.test",
    name: "Google owner",
  }));
  const { email, password, ...details } = input;
  const body = { ...details, idToken: "a".repeat(120) };
  delete process.env.WHATSAPP_OTP_DELIVERY_URL;
  delete process.env.WHATSAPP_OTP_DELIVERY_TOKEN;
  delete process.env.REGISTRATION_OTP_SECRET;
  await assert.rejects(
    beginRegistration({ ...body, email: "spoofed@example.test" }),
  );
  await assert.rejects(beginRegistration({ ...body, firebaseUid: "forged" }));
  const result = await beginRegistration(body);
  assert.equal(state.accounts, 1);
  assert.equal(state.sessions, 1);
  assert.equal(state.challenge, null);
  assert.equal(state.deliveries.length, 0);
  assert(result.user.passwordHash.startsWith("scrypt$"));
  assert.equal(result.user.firebaseUid, "verified-google-user");
  assert.equal(result.user.email, "verified@example.test");
  assert.equal(result.user.phone, "+919876543210");
  assert.equal(result.user.phoneVerifiedAt, null);
});

test("an invalid Google token cannot send an OTP or create a registration", async (t) => {
  const { beginRegistration, state } = await fixture(t);
  t.mock.method(firebaseIdentity, "verify", async () => {
    throw Object.assign(new Error("Invalid token"), { status: 401 });
  });
  const { email, password, ...details } = input;
  await assert.rejects(
    beginRegistration({ ...details, idToken: "a".repeat(120) }),
    (e) => e.status === 401,
  );
  assert.equal(state.deliveries.length, 0);
  assert.equal(state.challenge, null);
  assert.equal(state.accounts, 0);
});

test("incorrect attempts persist and lock verification after five failures", async (t) => {
  const { beginRegistration, finishRegistration, state } = await fixture(t);
  const started = await beginRegistration(input),
    code = state.deliveries[0].code,
    wrong = code === "000000" ? "000001" : "000000";
  for (let i = 0; i < 5; i++)
    await assert.rejects(
      finishRegistration(started.challengeId, wrong),
      (error) => error.status === 422,
    );
  assert.equal(state.challenge.attempts, 5);
  await assert.rejects(
    finishRegistration(started.challengeId, code),
    (error) => error.status === 429,
  );
  assert.equal(state.accounts, 0);
});
test("expired codes and a subdomain claimed during verification cannot create accounts", async (t) => {
  const { beginRegistration, finishRegistration, state } = await fixture(t);
  const started = await beginRegistration(input),
    code = state.deliveries[0].code;
  state.challenge.expiresAt = new Date(Date.now() - 1);
  await assert.rejects(
    finishRegistration(started.challengeId, code),
    (error) => error.status === 410,
  );
  state.challenge.expiresAt = new Date(Date.now() + 60000);
  state.taken = true;
  await assert.rejects(
    finishRegistration(started.challengeId, code),
    (error) => error.status === 409,
  );
  assert.equal(state.accounts, 0);
  assert.equal(state.businesses, 0);
});
test("resending enforces cooldown and invalidates the previous code", async (t) => {
  const { beginRegistration, resendRegistration, finishRegistration, state } =
    await fixture(t);
  const started = await beginRegistration(input),
    old = state.deliveries[0].code;
  await assert.rejects(
    resendRegistration(started.challengeId),
    (error) => error.status === 429,
  );
  state.challenge.sentAt = new Date(Date.now() - 61000);
  await resendRegistration(started.challengeId);
  assert.equal(state.deliveries.length, 2);
  assert(
    !matchesOtp(
      started.challengeId,
      old,
      state.challenge.otpHash,
      process.env.REGISTRATION_OTP_SECRET,
    ),
  );
  await assert.rejects(
    finishRegistration(started.challengeId, old),
    (error) => error.status === 422,
  );
  await finishRegistration(started.challengeId, state.deliveries[1].code);
  assert.equal(state.accounts, 1);
});
test("missing WhatsApp configuration fails closed and provider errors do not expose sensitive bodies", async (t) => {
  const { beginRegistration, state } = await fixture(t);
  delete process.env.WHATSAPP_OTP_DELIVERY_URL;
  await assert.rejects(
    beginRegistration(input),
    (error) => error.status === 503,
  );
  assert.equal(state.queries, 0);
  assert.equal(state.deliveries.length, 0);
  assert.equal(state.accounts, 0);
  process.env.WHATSAPP_OTP_DELIVERY_URL = "https://delivery.example.test/otp";
  await assert.rejects(
    sendRegistrationOtp(
      { phone: "+919876543210", code: "123456" },
      {
        fetchImpl: async () =>
          Response.json(
            { token: "private-secret", code: "123456" },
            { status: 500 },
          ),
      },
    ),
    (error) =>
      error.status === 502 &&
      !error.message.includes("123456") &&
      !error.message.includes("private-secret"),
  );
});
test("public registration availability returns only slug, availability and website base domain", async (t) => {
  const { state } = await fixture(t);
  const { registrationAvailability } =
    await import("../src/controllers/SubdomainController.js");
  let value;
  const res = { json: (result) => (value = result) };
  await registrationAvailability({ query: { slug: "test-pharmacy" } }, res);
  assert.equal(value.available, true);
  assert.deepEqual(Object.keys(value).sort(), [
    "available",
    "baseDomain",
    "slug",
  ]);
  state.taken = true;
  await registrationAvailability({ query: { slug: "test-pharmacy" } }, res);
  assert.equal(value.available, false);
  await assert.rejects(
    registrationAvailability({ query: { slug: "admin" } }, res),
  );
});
