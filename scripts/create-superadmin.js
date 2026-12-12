import { PlatformAdmin } from "../src/models/index.js";
import db from "../src/config/database.js";
import { credentials } from "../src/utils/validation.js";
import { hashPassword } from "../src/utils/password.js";
try {
  const input = credentials.parse({
    email: process.env.SUPERADMIN_EMAIL,
    password: process.env.SUPERADMIN_PASSWORD,
  });
  if (await PlatformAdmin.count({ where: { email: input.email } }))
    throw new Error(
      "Superadmin already exists. Use password recovery to reset access.",
    );
  await PlatformAdmin.create({
    email: input.email,
    passwordHash: await hashPassword(input.password),
  });
  console.log("Superadmin account created.");
} finally {
  await db.close();
}
