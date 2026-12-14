import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
process.env.DB_NAME ||= "unused_partner_test";
process.env.DB_USER ||= "unused";
process.env.DB_PASS ||= "unused";
const service = await import("../src/services/partner-applications.service.js");
const { default: Model } = await import("../src/models/PartnerApplication.js");
const { GeoCity } = await import("../src/models/Geography.js");
const { default: db } = await import("../src/config/database.js");
const input = () => ({
  submissionKey: randomUUID(),
  fullName: "Test Applicant",
  email: "Applicant@Example.test",
  phone: "9876543210",
  countryId: 101,
  stateId: 4022,
  cityId: 1,
  experience: "1-3 years",
  skills: ["Field sales"],
  hasLaptop: true,
  canTravel: true,
  availability: "Flexible",
  introduction: "I would introduce the product to local stores.",
  upResident: true,
  consent: true,
});
test("partner intake requires UP, contact consent, valid phone, bounded work details and forbids privileged fields", () => {
  const valid = service.partnerSchema.parse(input());
  assert.equal(valid.email, "applicant@example.test");
  assert.equal(valid.phone, "+919876543210");
  for (const change of [
    { stateId: 1 },
    { countryId: 1 },
    { cityId: 0 },
    { phone: "123" },
    { consent: false },
    { upResident: false },
    { status: "Selected" },
    { internalNotes: "injected" },
    { reviewedBy: 1 },
    { introduction: "short" },
    { skills: ["unknown"] },
  ])
    assert(!service.partnerSchema.safeParse({ ...input(), ...change }).success);
});
test("partner submission validates the city against the seeded UP catalog", async (t) => {
  t.mock.method(Model, "findOne", async () => null);
  const city = t.mock.method(GeoCity, "findOne", async (options) => {
    assert.deepEqual(options.where, { id: 1, stateId: 4022, countryId: 101 });
    return null;
  });
  const create = t.mock.method(Model, "create", () => {
    throw Error("Should not save outside-UP city");
  });
  await assert.rejects(
    service.submitPartnerApplication(input()),
    (e) => e.status === 422,
  );
  assert.equal(city.mock.callCount(), 1);
  assert.equal(create.mock.callCount(), 0);
});
test("identical retries return one saved reference while changed retries are rejected", async (t) => {
  let saved = null;
  const create = t.mock.method(Model, "create", async (value) => {
    saved = value;
    return value;
  });
  t.mock.method(Model, "findOne", async () => saved);
  t.mock.method(GeoCity, "findOne", async () => ({ name: "Lucknow" }));
  const body = input();
  const result = await service.submitPartnerApplication(body);
  assert.match(result.reference, /^KP-\d{4}-[A-F0-9]{16}$/);
  assert.equal(saved.cityName, "Lucknow");
  assert.equal(saved.consentVersion, "partner-v1");
  assert.deepEqual(await service.submitPartnerApplication(body), result);
  assert.equal(create.mock.callCount(), 1);
  await assert.rejects(
    service.submitPartnerApplication({
      ...body,
      fullName: "Changed Applicant",
    }),
    (e) => e.status === 409,
  );
  assert(!JSON.stringify(result).includes("applicant@"));
});
test("list responses omit private contact information and use bounded city/status pagination", async (t) => {
  t.mock.method(Model, "findAndCountAll", async (options) => {
    assert.deepEqual(options.where, {
      stateId: 4022,
      cityId: 11,
      status: "New",
    });
    assert.equal(options.limit, 20);
    assert.equal(options.offset, 20);
    assert(!options.attributes.includes("email"));
    assert(!options.attributes.includes("phone"));
    return { rows: [], count: 0 };
  });
  await service.listPartnerApplications({
    cityId: "11",
    status: "New",
    page: "2",
  });
  await assert.rejects(service.listPartnerApplications({ page: "-1" }));
});
test("review requires an interview time when scheduled and rejects stale edits under a row lock", async (t) => {
  assert(
    !service.reviewSchema.safeParse({
      status: "Interview scheduled",
      interviewAt: null,
      internalNotes: "",
      expectedVersion: 0,
    }).success,
  );
  let updates = 0;
  t.mock.method(db, "transaction", async (action) =>
    action({ LOCK: { UPDATE: "UPDATE" } }),
  );
  t.mock.method(Model, "findByPk", async (id, options) => {
    assert.equal(options.lock, "UPDATE");
    return {
      revision: 2,
      async update() {
        updates++;
      },
    };
  });
  await assert.rejects(
    service.reviewPartnerApplication(
      randomUUID(),
      {
        status: "Selected",
        interviewAt: null,
        internalNotes: "",
        expectedVersion: 1,
      },
      { id: 1 },
    ),
    (e) => e.status === 409,
  );
  assert.equal(updates, 0);
});
test("a business cookie cannot authenticate partner-review endpoints", async (t) => {
  const { requireSession } = await import("../src/config/authenticate.js");
  const { cookieName } = await import("../src/config/session.js");
  await assert.rejects(
    requireSession("platform")(
      { get: () => cookieName + "=" + "a".repeat(64) },
      {},
      () => assert.fail("Business cookie accepted"),
    ),
    (e) => e.status === 401,
  );
});
