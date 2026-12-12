import { authenticateDB, syncDB, closeDB } from "./services/db.service.js";
try {
  await authenticateDB();
  await syncDB();
  console.log("Initial schema is ready.");
} finally {
  await closeDB();
}
