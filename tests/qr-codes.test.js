import test from "node:test";
import assert from "node:assert/strict";
import {
  newQrCode,
  qrCodeSchema,
  qrMappingSchema,
  qrPrintSchema,
  qrDestination,
  qrPublicUrl,
} from "../src/utils/qrCodes.js";
process.env.DB_NAME ||= "unused_qr_unit_test";
process.env.DB_USER ||= "unused";
process.env.DB_PASS ||= "unused";
const { default: db } = await import("../src/config/database.js");
const { QrCode, QrCodeAssignmentHistory, Pharmacy } =
  await import("../src/models/index.js");
const service = await import("../src/services/qr-codes.service.js");
const platform = {
  realm: "platform",
  owner: { id: 1, active: true, email: "platform@example.test" },
};
const business = {
  realm: "business",
  owner: { id: 2, businessId: 3, role: "Owner" },
};
test("codes are random non-sequential IDs and print selections are bounded", () => {
  const codes = Array.from({ length: 100 }, newQrCode);
  assert.equal(new Set(codes).size, 100);
  for (const code of codes) assert(qrCodeSchema.safeParse(code).success);
  assert(!qrCodeSchema.safeParse("1").success);
  assert(!qrPrintSchema.safeParse({ codes: [] }).success);
  assert(!qrPrintSchema.safeParse({ codes: [codes[0], codes[0]] }).success);
  assert(!qrPrintSchema.safeParse({ codes: [...codes, newQrCode()] }).success);
  assert(
    !qrMappingSchema.safeParse({
      revision: 0,
      pharmacyId: 1,
      disabled: false,
      url: "https://evil.test",
    }).success,
  );
});
test("destinations use only validated current subdomains and preserve local ports", (t) => {
  for (const key of ["BASE_DOMAIN", "STOREFRONT_ORIGIN", "QR_PUBLIC_ORIGIN"]) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  process.env.BASE_DOMAIN = "localhost";
  process.env.STOREFRONT_ORIGIN = "http://localhost:3002";
  process.env.QR_PUBLIC_ORIGIN = "https://kemisto.com";
  assert.equal(
    qrDestination({ slug: "lifecare" }),
    "http://lifecare.localhost:3002/",
  );
  assert.equal(qrPublicUrl("ABCD234567"), "https://kemisto.com/q/ABCD234567");
  assert.throws(() => qrDestination({ slug: "evil.test/path" }));
  process.env.STOREFRONT_ORIGIN = "https://evil.test";
  assert.throws(() => qrDestination({ slug: "lifecare" }));
});
async function fixture(t) {
  const row = {
    id: 1,
    code: "ABCD234567",
    status: "Unassigned",
    revision: 0,
    pharmacyId: null,
    async update(patch) {
      Object.assign(this, patch);
    },
  };
  const state = {
    row,
    history: [],
    pharmacy: {
      id: 7,
      name: "Pharmacy",
      slug: "lifecare",
      businessId: 3,
      published: true,
      suspended: false,
    },
  };
  t.mock.method(db, "transaction", async (fn) =>
    fn({ LOCK: { UPDATE: "UPDATE" } }),
  );
  t.mock.method(QrCode, "findOne", async () => state.row);
  t.mock.method(QrCodeAssignmentHistory, "create", async (data) => {
    state.history.push(data);
  });
  t.mock.method(Pharmacy, "findByPk", async () => state.pharmacy);
  return state;
}
test("only platform accounts may map codes; mappings keep history and reject stale revisions", async (t) => {
  const state = await fixture(t);
  const input = { revision: 0, pharmacyId: 7, disabled: false };
  await assert.rejects(
    service.mapQrCode(state.row.code, input, business),
    (e) => e.status === 403,
  );
  await assert.rejects(
    service.mapQrCode(state.row.code, input, {
      realm: "platform",
      owner: { active: false },
    }),
    (e) => e.status === 403,
  );
  const result = await service.mapQrCode(state.row.code, input, platform);
  assert.equal(result.status, "Assigned");
  assert.equal(result.revision, 1);
  assert.equal(state.history.length, 1);
  assert.equal(state.history[0].pharmacyId, 7);
  await assert.rejects(
    service.mapQrCode(state.row.code, input, platform),
    (e) => e.status === 409,
  );
  assert.equal(state.history.length, 1);
  await service.mapQrCode(
    state.row.code,
    { revision: 1, pharmacyId: 7, disabled: true },
    platform,
  );
  assert.equal(state.row.status, "Disabled");
  assert.equal(state.history[1].previousPharmacyId, 7);
});
test("resolver handles unassigned, disabled and unpublished branches; subdomain edits need no reprint", async (t) => {
  const state = await fixture(t);
  const previous = {
    domain: process.env.BASE_DOMAIN,
    origin: process.env.STOREFRONT_ORIGIN,
  };
  process.env.BASE_DOMAIN = "localhost";
  process.env.STOREFRONT_ORIGIN = "http://localhost:3002";
  t.after(() => {
    for (const [key, val] of [
      ["BASE_DOMAIN", previous.domain],
      ["STOREFRONT_ORIGIN", previous.origin],
    ]) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  });
  assert.equal((await service.resolveQrCode("1")).state, "unknown");
  assert.equal(
    (await service.resolveQrCode(state.row.code)).state,
    "unassigned",
  );
  state.row.status = "Assigned";
  state.row.pharmacyId = 7;
  assert.equal(
    (await service.resolveQrCode(state.row.code)).url,
    "http://lifecare.localhost:3002/",
  );
  state.pharmacy.slug = "renamed";
  assert.equal(
    (await service.resolveQrCode(state.row.code)).url,
    "http://renamed.localhost:3002/",
  );
  state.pharmacy.published = false;
  assert.equal(
    (await service.resolveQrCode(state.row.code)).state,
    "unavailable",
  );
  state.pharmacy.published = true;
  state.pharmacy.suspended = true;
  assert.equal(
    (await service.resolveQrCode(state.row.code)).state,
    "unavailable",
  );
  state.row.status = "Disabled";
  assert.equal((await service.resolveQrCode(state.row.code)).state, "disabled");
});
test("business listing and downloads cannot access codes assigned to another business", async (t) => {
  await fixture(t);
  t.mock.method(Pharmacy, "findOne", async (options) => {
    assert.equal(options.where.businessId, 3);
    return null;
  });
  await assert.rejects(
    service.businessQrCodes("8", business),
    (e) => e.status === 404,
  );
  t.mock.method(Pharmacy, "findAll", async (options) => {
    assert.equal(options.where.businessId, 3);
    return [{ id: 7 }];
  });
  t.mock.method(QrCode, "findAll", async (options) => {
    assert.equal(options.where.status, "Assigned");
    assert(options.where.pharmacyId);
    return [];
  });
  await assert.rejects(
    service.printableQrCodes({ codes: ["ABCD234567"] }, business),
    (e) => e.status === 404,
  );
});
