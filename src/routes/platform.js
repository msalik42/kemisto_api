import { Router } from "express";
import AuthController from "../controllers/AuthController.js";
import AccountController from "../controllers/AccountController.js";
import { requireSession } from "../config/authenticate.js";
import {
  platformAuthLimiter,
  recoveryLimiter,
  platformProvisionLimiter,
  subdomainLimiter,
} from "../config/rateLimiters.js";
import { getState, command } from "../controllers/PlatformController.js";
import * as platformBusiness from "../controllers/PlatformBusinessController.js";
import { registrationAvailability } from "../controllers/SubdomainController.js";
import * as partners from "../controllers/PartnerApplicationController.js";
import * as qr from "../controllers/QrCodeController.js";
import { qrGenerationLimiter, qrPrintLimiter } from "../config/rateLimiters.js";
const router = Router(),
  auth = AuthController("platform"),
  account = AccountController("platform"),
  authenticate = requireSession("platform");
router.post("/auth/login", platformAuthLimiter, auth.login);
router.post("/auth/forgot-password", recoveryLimiter, account.forgot);
router.post("/auth/reset-password", platformAuthLimiter, account.reset);
router.post(
  "/auth/change-password",
  authenticate,
  platformAuthLimiter,
  account.change,
);
router.get("/auth/me", authenticate, auth.me);
router.post("/auth/logout", authenticate, auth.logout);
router.use(authenticate);
router.get("/qr-codes", qr.list);
router.post("/qr-codes", qrGenerationLimiter, qr.generate);
router.post("/qr-codes/print", qrPrintLimiter, qr.print);
router.patch("/qr-codes/:code", qr.update);
router.get("/qr-codes/:code/history", qr.history);
router.get("/qr-codes/:code/artwork", qr.artwork);
router.get("/partner-applications", partners.list);
router.get("/partner-applications/:id", partners.detail);
router.patch("/partner-applications/:id", partners.review);
router.get("/subdomain", subdomainLimiter, registrationAvailability);
router.post("/businesses", platformProvisionLimiter, platformBusiness.create);
router.get("/state", getState);
router.post("/commands", command);
export default router;
