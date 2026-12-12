import { Router } from "express";
import { Pharmacist } from "../models/index.js";
import { pharmacistSchema } from "../utils/validation.js";
import InventoryController from "../controllers/InventoryController.js";
const controller = InventoryController(
  Pharmacist,
  pharmacistSchema,
  "pharmacists",
);
const router = Router();
router.get("/", controller.list);
router.post("/", controller.create);
router.put("/:id", controller.update);
router.delete("/:id", controller.remove);
export default router;
