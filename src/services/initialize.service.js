import db from "../config/database.js";
import { authenticateDB, syncDB } from "./db.service.js";
import { seedEmptyBusinessDatabase } from "./initialData.service.js";
export async function initializeApplication({ migrate = false } = {}) {
  await authenticateDB();
  const tables = await db.getQueryInterface().showAllTables();
  if (migrate || tables.length === 0) await syncDB();
  return seedEmptyBusinessDatabase();
}
