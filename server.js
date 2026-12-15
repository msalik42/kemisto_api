import { app } from "./src/app.js";
import db from "./src/config/database.js";
import { initializeApplication } from "./src/services/initialize.service.js";
import { logError } from "./src/utils/logger.js";
for (const name of ["ADMIN_ORIGIN", "SUPERADMIN_ORIGIN"]) {
  if (!process.env[name]) throw new Error(name + " is required.");
  new URL(process.env[name]);
}
const initialData = await initializeApplication();
if (initialData.superadmin.seeded)
  console.log(
    "Initial superadmin account created from configured credentials.",
  );
if (initialData.seeded)
  console.log(
    "Initial sample business accounts created. Credentials are in .local/initial-accounts.json.",
  );
const server = app.listen(
  Number(process.env.PORT || 4000),
  process.env.HOST || "127.0.0.1",
  () => console.log("Kemisto API is ready."),
);
async function shutdown() {
  server.close(async () => {
    await db.close();
    process.exit(0);
  });
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
process.on("unhandledRejection", (reason) => {
  logError("Unhandled promise rejection", reason);
});
