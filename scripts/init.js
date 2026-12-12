import db from "../src/config/database.js";
import { initializeApplication } from "../src/services/initialize.service.js";
try {
  console.log(await initializeApplication({ migrate: true }));
} finally {
  await db.close();
}
