import { seedGeography } from "./geography.service.js";
import PartnerApplication from "../models/PartnerApplication.js";
import QrCode from "../models/QrCode.js";
import QrCodeAssignmentHistory from "../models/QrCodeAssignmentHistory.js";
import db from "../config/database.js";
import { authenticateDB, syncDB } from "./db.service.js";
import { seedEmptyBusinessDatabase } from "./initialData.service.js";
import { seedInitialSuperadmin } from "./initialSuperadmin.service.js";
export async function initializeApplication({ migrate = false } = {}) {
  await authenticateDB();
  const tables = await db.getQueryInterface().showAllTables();
  if (migrate || tables.length === 0) await syncDB();
  const geography = await seedGeography();
  await PartnerApplication.sync();
  await QrCode.sync();
  await QrCodeAssignmentHistory.sync();
  const superadmin = await seedInitialSuperadmin();
  return { ...(await seedEmptyBusinessDatabase()), superadmin, geography };
}
