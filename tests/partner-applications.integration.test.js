import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

test(
  "MySQL partner intake, receipt retry and Superadmin review persist atomically (rolled back)",
  { skip: process.env.PARTNER_DB_INTEGRATION !== "1" },
  async (t) => {
    const { default: db } = await import("../src/config/database.js");
    const { default: Model } =
      await import("../src/models/PartnerApplication.js");
    const { GeoCity } = await import("../src/models/Geography.js");
    const { default: PlatformAdmin } =
      await import("../src/models/PlatformAdmin.js");
    const service =
      await import("../src/services/partner-applications.service.js");
    const city = await GeoCity.findOne({
      where: { stateId: 4022, countryId: 101 },
    });
    const actor = await PlatformAdmin.findOne({ where: { active: true } });
    assert(city && actor, "Initialize the local database first");
    const email = "partner-smoke-" + randomUUID() + "@example.test";
    const transaction = await db.transaction();
    try {
      for (const method of [
        "findOne",
        "findByPk",
        "findAndCountAll",
        "create",
      ]) {
        const original = Model[method].bind(Model);
        t.mock.method(Model, method, (input, options) =>
          original(input, { ...options, transaction }),
        );
      }
      // findOne/findAndCountAll take options as the first argument.
      for (const method of ["findOne", "findAndCountAll"]) {
        Model[method].mock.restore();
        const original = Model[method].bind(Model);
        t.mock.method(Model, method, (options) =>
          original({ ...options, transaction }),
        );
      }
      t.mock.method(db, "transaction", async (action) => action(transaction));
      const input = {
        submissionKey: randomUUID(),
        fullName: "Test Partner (rollback)",
        email,
        phone: "9876543210",
        countryId: 101,
        stateId: 4022,
        cityId: city.id,
        experience: "1-3 years",
        skills: ["Field sales"],
        hasLaptop: true,
        canTravel: true,
        availability: "Flexible",
        introduction:
          "A temporary test applicant for local product onboarding.",
        upResident: true,
        consent: true,
      };
      const receipt = await service.submitPartnerApplication(input);
      assert.deepEqual(await service.submitPartnerApplication(input), receipt);
      const row = await Model.findOne({ where: { email } });
      assert(row);
      assert.equal(row.cityName, city.name);
      const detail = await service.getPartnerApplication(row.id);
      assert.equal(detail.email, email);
      assert.equal(detail.requestHash, undefined);
      await service.reviewPartnerApplication(
        row.id,
        {
          status: "Interview scheduled",
          internalNotes: "Test review only",
          interviewAt: "2026-12-20T11:00:00+05:30",
          expectedVersion: 0,
        },
        actor,
      );
      const updated = await Model.findByPk(row.id);
      assert.equal(updated.revision, 1);
      assert.equal(updated.reviewedBy, actor.id);
      assert.equal(updated.status, "Interview scheduled");
      assert.equal(
        updated.interviewAt.toISOString(),
        "2026-12-20T05:30:00.000Z",
      );
      await assert.rejects(
        service.reviewPartnerApplication(
          row.id,
          {
            status: "Selected",
            internalNotes: "",
            interviewAt: null,
            expectedVersion: 0,
          },
          actor,
        ),
        (e) => e.status === 409,
      );
    } finally {
      await transaction.rollback();
    }
    assert.equal(
      await Model.count({ where: { email } }),
      0,
      "No dummy applications should remain",
    );
    await db.close();
  },
);
