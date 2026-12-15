import { Pharmacy } from "../models/index.js";
import { Op } from "sequelize";
import { fail } from "../utils/response.js";
import { Router } from "express";
import auth from "./auth.js";
import business from "./business.js";
import platform from "./platform.js";
import admin from "./admin.js";
import { getStore } from "../controllers/StoreController.js";
import database from "../config/database.js";
import { recordEvent } from "../controllers/AnalyticsController.js";
import { inventory as syncInventory } from "../controllers/SyncController.js";
import { search as medicineSearch } from "../controllers/MedicineSearchController.js";
import { publicSearchLimiter } from "../config/rateLimiters.js";
import { partnerLocations } from "../services/geography.service.js";
import { submit as submitPartner } from "../controllers/PartnerApplicationController.js";
import { partnerApplicationLimiter } from "../config/rateLimiters.js";
import { resolve as resolveQr } from "../controllers/QrCodeController.js";
const router = Router();
router.get("/public/qr-codes/:code", publicSearchLimiter, resolveQr);
router.post(
  "/public/partner-applications",
  partnerApplicationLimiter,
  submitPartner,
);
router.get("/public/partner-locations", publicSearchLimiter, async (req, res) =>
  res.json(await partnerLocations()),
);
router.get("/health", async (req, res) => {
  await database.authenticate();
  res.json({ status: "ok" });
});
router.post("/agent/inventory", syncInventory);
router.post("/public/medicine-search", publicSearchLimiter, medicineSearch);
router.use("/auth", auth);
router.use("/admin", admin);
router.use("/business", business);
router.use("/platform", platform);
router.get("/public/resolve", async (req, res) => {
  const host = String(req.query.host || "").toLowerCase();
  if (!/^[a-z0-9.-]{1,253}$/.test(host)) throw fail(404, "Pharmacy not found.");
  const store = await Pharmacy.findOne({
    where: {
      customDomain: host,
      published: true,
      suspended: false,
      domainVerifiedAt: { [Op.ne]: null },
    },
    attributes: ["slug"],
  });
  if (!store) throw fail(404, "Pharmacy not found.");
  res.json({ slug: store.slug });
});
router.get("/public/stores/:slug", getStore);
router.post("/public/stores/:slug/events", recordEvent);
export default router;
