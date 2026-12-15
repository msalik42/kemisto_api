import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
test(
  "MySQL activation requests persist once per business without creating payment records (rolled back)",
  { skip: process.env.SUBSCRIPTION_DB_INTEGRATION !== "1" },
  async (t) => {
    const { default: db } = await import("../src/config/database.js");
    const { Business, Pharmacy, SupportTicket, Invoice } =
      await import("../src/models/index.js");
    const { applyBusinessCommands } =
      await import("../src/services/workspace.service.js");
    const transaction = await db.transaction();
    let businessId;
    try {
      const business = await Business.create(
        { name: "Temporary subscription test" },
        { transaction },
      );
      businessId = business.id;
      const pharmacy = await Pharmacy.create(
        {
          businessId,
          name: "Temporary Pharmacy",
          slug: "sub-" + randomUUID(),
          settings: { plan: "Starter" },
        },
        { transaction },
      );
      t.mock.method(db, "transaction", async (action) => action(transaction));
      const owner = {
        id: 99999,
        businessId,
        role: "Owner",
        email: "test-owner@example.test",
      };
      const payload = (revision) => ({
        revision,
        operations: [
          {
            kind: "subscription.request",
            storeId: String(pharmacy.id),
            data: {},
          },
        ],
      });
      const result = await applyBusinessCommands(owner, payload(0));
      assert.equal(result.data.stores[0].plan, "Kemisto Complete");
      assert.equal(result.data.subscriptionPlan.renewalMonthly, 299);
      assert.equal(result.data.subscriptionPlan.introductoryMonths, 6);
      assert.equal(result.data.tickets.length, 1);
      await applyBusinessCommands(owner, payload(1));
      assert.equal(
        await SupportTicket.count({
          where: { pharmacyId: pharmacy.id },
          transaction,
        }),
        1,
      );
      assert.equal(
        await Invoice.count({
          where: { pharmacyId: pharmacy.id },
          transaction,
        }),
        0,
      );
    } finally {
      await transaction.rollback();
    }
    assert.equal(await Business.count({ where: { id: businessId } }), 0);
    await db.close();
  },
);
