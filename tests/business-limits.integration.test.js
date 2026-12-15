import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
test(
  "MySQL store allowances enforce default, Superadmin approval and subsequent cap without deleting stores",
  { skip: process.env.STORE_LIMIT_DB_INTEGRATION !== "1" },
  async (t) => {
    const { default: db } = await import("../src/config/database.js");
    const { Business, Pharmacy, PlatformAdmin } =
      await import("../src/models/index.js");
    const { applyBusinessCommands } =
      await import("../src/services/workspace.service.js");
    const { changeBusinessStoreLimit } =
      await import("../src/services/business-limits.service.js");
    const transaction = await db.transaction();
    let businessId;
    try {
      const business = await Business.create(
        { name: "Temporary allowance test" },
        { transaction },
      );
      businessId = business.id;
      assert.equal(business.storeLimit, 1);
      await Pharmacy.create(
        {
          businessId,
          name: "Temporary original store",
          slug: "cap-" + randomUUID(),
          published: false,
          suspended: true,
        },
        { transaction },
      );
      const owner = {
        id: 9999999,
        businessId,
        email: "temporary-owner@example.test",
        role: "Owner",
      };
      const actor = await PlatformAdmin.findOne({
        where: { active: true },
        transaction,
      });
      assert(actor);
      t.mock.method(db, "transaction", async (action) => action(transaction));
      const operation = {
        kind: "store.create",
        data: {
          name: "Approved branch",
          city: "Lucknow",
          slug: "cap-new-" + randomUUID(),
        },
      };
      await assert.rejects(
        applyBusinessCommands(owner, { revision: 0, operations: [operation] }),
        (e) => e.status === 403,
      );
      assert.equal(
        await Pharmacy.count({ where: { businessId }, transaction }),
        1,
      );
      await changeBusinessStoreLimit(
        String(businessId),
        { storeLimit: 2 },
        "0",
        { realm: "platform", actor },
        transaction,
      );
      const saved = await applyBusinessCommands(owner, {
        revision: 1,
        operations: [operation],
      });
      assert.equal(saved.data.businesses.length, 1);
      assert.equal(saved.data.businesses[0].storeLimit, 2);
      assert.equal(saved.data.businesses[0].storeCount, 2);
      assert.equal(saved.revision, 2);
      await assert.rejects(
        applyBusinessCommands(owner, {
          revision: 2,
          operations: [
            {
              ...operation,
              data: { ...operation.data, slug: "cap-next-" + randomUUID() },
            },
          ],
        }),
        (e) => e.status === 403,
      );
      await assert.rejects(
        changeBusinessStoreLimit(
          String(businessId),
          { storeLimit: 5 },
          "1",
          { realm: "platform", actor },
          transaction,
        ),
        (e) => e.status === 409,
      );
      await changeBusinessStoreLimit(
        String(businessId),
        { storeLimit: 1 },
        "2",
        { realm: "platform", actor },
        transaction,
      );
      assert.equal(
        await Pharmacy.count({ where: { businessId }, transaction }),
        2,
      );
      assert.equal(
        (await Business.findByPk(businessId, { transaction })).storeLimit,
        1,
      );
    } finally {
      await transaction.rollback();
    }
    assert.equal(await Business.count({ where: { id: businessId } }), 0);
    await db.close();
  },
);
