import { Router } from "express";
import AuthController from "../controllers/AuthController.js";
import authenticate from "../config/authenticate.js";
import {
  authLimiter,
  recoveryLimiter,
  subdomainLimiter,
} from "../config/rateLimiters.js";
import { registrationAvailability } from "../controllers/SubdomainController.js";
import * as registration from "../controllers/RegistrationController.js";
import { otpLimiter } from "../config/rateLimiters.js";
import AccountController from "../controllers/AccountController.js";
import * as googleAuth from "../controllers/GoogleAuthController.js";
const account = AccountController("business");
const router = Router();
const controller = AuthController();
router.get("/subdomain", subdomainLimiter, registrationAvailability);
router.post("/register", authLimiter, registration.start);
router.get("/register/options", registration.options);
router.post("/register/verify", otpLimiter, registration.verify);
router.post("/register/resend", otpLimiter, registration.resend);
router.post("/login", authLimiter, controller.login);
router.post("/firebase-login", authLimiter, googleAuth.login);
router.post("/change-password", authenticate, authLimiter, account.change);
router.get("/me", authenticate, controller.me);
router.post("/forgot-password", recoveryLimiter, account.forgot);
router.post("/reset-password", authLimiter, account.reset);
router.post("/logout", authenticate, controller.logout);
export default router;
