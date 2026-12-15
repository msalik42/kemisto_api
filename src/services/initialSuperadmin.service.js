import db from "../config/database.js";
import { PlatformAdmin } from "../models/index.js";
import { credentials } from "../utils/validation.js";
import { digest, hashPassword } from "../utils/password.js";

const query = (connection, sql, values) =>
  new Promise((resolve, reject) =>
    connection.query(sql, values, (error, rows) =>
      error ? reject(error) : resolve(rows),
    ),
  );

export async function seedInitialSuperadmin() {
  if (process.env.SEED_SUPERADMIN === "false")
    return { seeded: false, reason: "disabled" };
  // Never reset a password, reactivate an account, or add a second seed admin.
  if (await PlatformAdmin.count())
    return { seeded: false, reason: "superadmin-exists" };
  if (!process.env.SUPERADMIN_EMAIL || !process.env.SUPERADMIN_PASSWORD)
    return { seeded: false, reason: "credentials-not-configured" };
  const input = credentials
    .strict()
    .parse({
      email: process.env.SUPERADMIN_EMAIL,
      password: process.env.SUPERADMIN_PASSWORD,
    });
  const connection = await db.connectionManager.getConnection();
  const lockName =
    "kemisto-superadmin-" + digest(db.config.database).slice(0, 32);
  let locked = false;
  try {
    const rows = await query(connection, "SELECT GET_LOCK(?, 30) AS acquired", [
      lockName,
    ]);
    if (Number(rows[0].acquired) !== 1)
      throw new Error("Superadmin seed lock is busy. Retry initialization.");
    locked = true;
    return await db.transaction(async (transaction) => {
      if (await PlatformAdmin.count({ transaction }))
        return { seeded: false, reason: "superadmin-exists" };
      await PlatformAdmin.create(
        {
          email: input.email,
          passwordHash: await hashPassword(input.password),
          active: true,
        },
        { transaction },
      );
      return { seeded: true, email: input.email };
    });
  } finally {
    if (locked)
      await query(connection, "SELECT RELEASE_LOCK(?)", [lockName]).catch(
        () => {},
      );
    await db.connectionManager.releaseConnection(connection);
  }
}
