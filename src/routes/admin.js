import { Router } from "express";
import authenticate from "../config/authenticate.js";
import { Pharmacy } from "../models/index.js";
import { fail } from "../utils/response.js";
import {
  getProfile,
  updateProfile,
  getSummary,
} from "../controllers/PharmacyController.js";
import medicines from "./medicine.js";
import licences from "./licence.js";
import pharmacists from "./pharmacist.js";
const router = Router();
router.use(authenticate);
router.use(async (req, res, next) => {
  if (!["GET", "HEAD"].includes(req.method) && req.owner.role === "Viewer")
    throw fail(403, "Read-only access.");
  const store = await Pharmacy.findOne({
    where: { id: req.owner.pharmacyId, businessId: req.owner.businessId },
  });
  if (!store || store.suspended)
    throw fail(403, "This pharmacy is unavailable.");
  next();
});
router.get("/profile", getProfile);
router.put("/profile", updateProfile);
router.get("/summary", getSummary);
router.use("/medicines", medicines);
router.use("/licences", licences);
router.use("/pharmacists", pharmacists);
export default router;
