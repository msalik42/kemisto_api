import { randomBytes } from "node:crypto";
import { mkdir, open } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Transaction } from "sequelize";
import db from "../config/database.js";
import {
  Business,
  Pharmacy,
  User,
  Medicine,
  Licence,
  Pharmacist,
  Invoice,
  SupportTicket,
  AuditEvent,
  DailyMetric,
} from "../models/index.js";
import { hashPassword, digest } from "../utils/password.js";
import {
  initialBusinesses,
  initialMedicines,
  initialTemplates,
} from "../config/initialBusinesses.js";
const credentialsPath = fileURLToPath(
  new URL("../../.local/initial-accounts.json", import.meta.url),
);
const businessTables = [Business, User, Pharmacy];
const query = (connection, sql, values) =>
  new Promise((resolve, reject) =>
    connection.query(sql, values, (error, rows) =>
      error ? reject(error) : resolve(rows),
    ),
  );

export async function seedEmptyBusinessDatabase() {
  if (process.env.SEED_INITIAL_DATA === "false")
    return { seeded: false, reason: "disabled" };
  // The separate platform account tables do not count as business data.
  if (
    (await Promise.all(businessTables.map((model) => model.count()))).some(
      (count) => count > 0,
    )
  )
    return { seeded: false, reason: "business-data-exists" };
  const connection = await db.connectionManager.getConnection();
  const lockName = "kemisto-init-" + digest(db.config.database).slice(0, 32);
  let locked = false;
  try {
    const rows = await query(connection, "SELECT GET_LOCK(?, 30) AS acquired", [
      lockName,
    ]);
    if (Number(rows[0].acquired) !== 1)
      throw new Error("Initial data lock is busy. Retry startup.");
    locked = true;
    const result = await db.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE },
      async (transaction) => {
        const counts = await Promise.all(
          businessTables.map((model) => model.count({ transaction })),
        );
        if (counts.some((count) => count > 0))
          return { seeded: false, reason: "business-data-exists" };
        const accounts = [],
          now = new Date();
        for (const [index, fixture] of initialBusinesses.entries()) {
          const number = String(index + 1).padStart(2, "0");
          const business = await Business.create(
            { name: fixture.name, revision: 0 },
            { transaction },
          );
          const pharmacies = [];
          for (let branch = 0; branch < 2; branch++) {
            const name = fixture.name + (branch ? " - East Branch" : "");
            const address =
              24 +
              index * 5 +
              branch +
              " Sample Market Road, " +
              fixture.city +
              ", " +
              fixture.state +
              " " +
              fixture.pin;
            const plan = ["Starter", "Professional", "Business"][index % 3];
            const pharmacy = await Pharmacy.create(
              {
                businessId: business.id,
                name,
                slug: fixture.slug + (branch ? "-east" : ""),
                address,
                city: fixture.city,
                phone: "+91 90000 " + String(10000 + index * 10 + branch),
                email: fixture.slug + (branch ? ".east" : "") + "@example.test",
                description:
                  "Fictional pharmacy created for local development. All store, licence, pharmacist and stock details are sample data.",
                hours: branch
                  ? "Monday to Saturday, 10 am to 8 pm"
                  : "Monday to Saturday, 9 am to 9 pm",
                published: true,
                suspended: false,
                stockUpdatedAt: now,
                settings: {
                  template:
                    initialTemplates[
                      (index + branch) % initialTemplates.length
                    ],
                  plan,
                  logo: "",
                  sync: {
                    software: "",
                    connected: false,
                    automatic: false,
                    last: "",
                    status: "Not connected",
                  },
                },
              },
              { transaction },
            );
            pharmacies.push(pharmacy);
            await Medicine.bulkCreate(
              initialMedicines.map(
                ([medicine, sku, pack, price], position) => ({
                  pharmacyId: pharmacy.id,
                  name: medicine,
                  sku,
                  pack,
                  price,
                  quantity:
                    (position + index + branch) % 6 === 0
                      ? 0
                      : 15 + ((position * 7 + index * 3 + branch) % 120),
                }),
              ),
              { transaction },
            );
            await Licence.create(
              {
                pharmacyId: pharmacy.id,
                number: "SAMPLE-DL-" + number + "-" + (branch + 1),
                holder: fixture.owner,
                premises: address,
                visible: true,
              },
              { transaction },
            );
            await Pharmacist.create(
              {
                pharmacyId: pharmacy.id,
                name: "Sample Pharmacist " + number + "-" + (branch + 1),
                qualification: index % 2 ? "D.Pharm" : "B.Pharm",
                registration: "SAMPLE-REG-" + number + "-" + (branch + 1),
                photo: "",
                visible: true,
              },
              { transaction },
            );
            await AuditEvent.create(
              {
                pharmacyId: pharmacy.id,
                actor: "Database initializer",
                action: "Sample pharmacy profile and 20 medicines initialized",
              },
              { transaction },
            );
            const metrics = Array.from({ length: 7 }, (_, day) => {
              const date = new Date(now);
              date.setUTCDate(date.getUTCDate() - 6 + day);
              return {
                pharmacyId: pharmacy.id,
                date: date.toISOString().slice(0, 10),
                visits: 20 + index * 5 + day * 3 + branch,
                searches: 5 + index + day,
                contacts: 1 + ((index + day) % 5),
              };
            });
            await DailyMetric.bulkCreate(metrics, { transaction });
          }
          for (const role of ["Owner", "Manager", "Viewer"]) {
            const email =
              (role === "Owner" ? "owner" : role.toLowerCase()) +
              number +
              "@kemisto.test";
            const password = "Km!" + randomBytes(12).toString("base64url");
            await User.create(
              {
                businessId: business.id,
                pharmacyId: pharmacies[0].id,
                name:
                  role === "Owner"
                    ? fixture.owner
                    : "Sample " + role + " " + number,
                email,
                role,
                status: "Active",
                passwordHash: await hashPassword(password),
              },
              { transaction },
            );
            accounts.push({
              pharmacy: fixture.name,
              city: fixture.city,
              email,
              password,
              role,
              website: pharmacies[0].slug + ".kemisto.com",
            });
          }
          const pharmacyId = pharmacies[0].id;
          await SupportTicket.create(
            {
              pharmacyId,
              subject: "Sample onboarding request",
              message:
                "This sample request demonstrates the pharmacy support workflow.",
              status: index % 3 === 0 ? "Resolved" : "Open",
            },
            { transaction },
          );
          const requestedPlan = index % 2 ? "Business" : "Professional";
          await Invoice.create(
            {
              pharmacyId,
              plan: requestedPlan,
              amount: requestedPlan === "Business" ? 3999 : 1999,
              status: "Awaiting payment",
            },
            { transaction },
          );
        }
        await mkdir(dirname(credentialsPath), { recursive: true });
        // Write credentials before commit so a failed file write also rolls back account creation.
        const file = await open(credentialsPath, "w", 0o600);
        try {
          await file.writeFile(
            JSON.stringify(
              { sampleData: true, generatedAt: now.toISOString(), accounts },
              null,
              2,
            ),
            { encoding: "utf8" },
          );
          await file.sync();
        } finally {
          await file.close();
        }
        return {
          seeded: true,
          businesses: initialBusinesses.length,
          pharmacies: initialBusinesses.length * 2,
          accounts: accounts.length,
          credentialsPath,
        };
      },
    );
    return result;
  } finally {
    if (locked)
      await query(connection, "SELECT RELEASE_LOCK(?)", [lockName]).catch(
        () => {},
      );
    await db.connectionManager.releaseConnection(connection);
  }
}
