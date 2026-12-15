import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
test(
  "MySQL QR codes can be assigned, reassigned and disabled with isolated business reads (rolled back)",
  { skip: process.env.QR_DB_INTEGRATION !== "1" },
  async (t) => {
    const { default: db } = await import("../src/config/database.js");
    const {
      Business,
      Pharmacy,
      PlatformAdmin,
      QrCode,
      QrCodeAssignmentHistory,
      User,
      Session,
      PlatformSession,
    } = await import("../src/models/index.js");
    const service = await import("../src/services/qr-codes.service.js");
    const actor = await PlatformAdmin.findOne({ where: { active: true } });
    assert(actor);
    const transaction = await db.transaction();
    try {
      const business = await Business.create(
        { name: "Temporary QR test" },
        { transaction },
      );
      const branch = await Pharmacy.create(
        {
          businessId: business.id,
          name: "Temporary QR pharmacy",
          slug: "qr-" + randomUUID(),
          published: true,
        },
        { transaction },
      );
      const other = await Pharmacy.create(
        {
          businessId: business.id,
          name: "Temporary QR branch",
          slug: "qr-" + randomUUID(),
          published: true,
        },
        { transaction },
      );
      const context = { realm: "platform", owner: actor };
      t.mock.method(db, "transaction", async (action) => action(transaction));
      for (const Model of [
        Pharmacy,
        QrCode,
        QrCodeAssignmentHistory,
        Session,
        PlatformSession,
      ])
        for (const method of ["findOne", "findAll", "findByPk"]) {
          const original = Model[method].bind(Model);
          t.mock.method(Model, method, async (...args) => {
            if (method === "findByPk")
              return original(args[0], { ...args[1], transaction });
            return original({ ...args[0], transaction });
          });
        }
      const generated = await service.generateQrCodes({ quantity: 2 }, context);
      const code = generated.codes[0].code;
      assert.equal((await service.resolveQrCode(code)).state, "unassigned");
      await service.mapQrCode(
        code,
        { revision: 0, pharmacyId: branch.id, disabled: false },
        context,
      );
      assert.match(
        (await service.resolveQrCode(code)).url,
        new RegExp(branch.slug),
      );
      const owner = { realm: "business", owner: { businessId: business.id } };
      assert.equal(
        (await service.businessQrCodes(branch.id, owner)).codes.length,
        1,
      );
      await branch.update(
        { slug: "qr-renamed-" + randomUUID() },
        { transaction },
      );
      assert.match((await service.resolveQrCode(code)).url, /qr-renamed-/);
      await service.mapQrCode(
        code,
        { revision: 1, pharmacyId: other.id, disabled: false },
        context,
      );
      assert.equal(
        (await service.businessQrCodes(branch.id, owner)).codes.length,
        0,
      );
      assert.equal(
        (await service.businessQrCodes(other.id, owner)).codes.length,
        1,
      );
      // Exercise the actual authenticated print endpoints without retaining test sessions.
      const user = await User.create(
        {
          businessId: business.id,
          pharmacyId: other.id,
          email: randomUUID() + "@qr-test.invalid",
          passwordHash: "not-a-login-password",
          role: "Owner",
          status: "Active",
        },
        { transaction },
      );
      const { createSession } =
        await import("../src/services/session.service.js");
      const { cookieName, platformCookieName } =
        await import("../src/config/session.js");
      const businessToken = await createSession(user, "business", transaction);
      const platformToken = await createSession(actor, "platform", transaction);
      const { app } = await import("../src/app.js");
      const server = app.listen(0, "127.0.0.1");
      await new Promise((resolve) => server.once("listening", resolve));
      const base = "http://127.0.0.1:" + server.address().port;
      try {
        for (const [path, cookie, origin] of [
          [
            "/platform/qr-codes/print",
            platformCookieName + "=" + platformToken,
            process.env.SUPERADMIN_ORIGIN,
          ],
          [
            "/business/qr-codes/print",
            cookieName + "=" + businessToken,
            process.env.ADMIN_ORIGIN,
          ],
        ]) {
          const response = await fetch(base + path, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Cookie: cookie,
              Origin: origin,
            },
            body: JSON.stringify({ codes: [code], layout: "A5" }),
          });
          assert.equal(response.status, 200);
          assert.match(
            response.headers.get("content-type"),
            /application\/pdf/,
          );
          assert.match(
            response.headers.get("content-disposition"),
            /kemisto-qr-displays.pdf/,
          );
          assert.equal(
            Buffer.from(await response.arrayBuffer())
              .subarray(0, 5)
              .toString(),
            "%PDF-",
          );
        }
        const forbidden = await fetch(base + "/platform/qr-codes/print", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: process.env.SUPERADMIN_ORIGIN,
            Cookie: cookieName + "=" + businessToken,
          },
          body: JSON.stringify({ codes: [code] }),
        });
        assert.equal(forbidden.status, 401);
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
      await service.mapQrCode(
        code,
        { revision: 2, pharmacyId: other.id, disabled: true },
        context,
      );
      assert.equal((await service.resolveQrCode(code)).state, "disabled");
      await assert.rejects(
        service.printableQrCodes({ codes: [code] }, owner),
        (e) => e.status === 404,
      );
      assert.equal((await service.qrHistory(code, context)).history.length, 4);
      await assert.rejects(
        service.businessQrCodes(other.id, {
          realm: "business",
          owner: { businessId: 999999999 },
        }),
        (e) => e.status === 404,
      );
    } finally {
      t.mock.restoreAll();
      await transaction.rollback();
      await db.close();
    }
  },
);
