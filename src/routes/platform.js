import { Router } from "express";
import AuthController from "../controllers/AuthController.js";
import AccountController from "../controllers/AccountController.js";
import { requireSession } from "../config/authenticate.js";
import {
  platformAuthLimiter,
  recoveryLimiter,
} from "../config/rateLimiters.js";
import { getState, command } from "../controllers/PlatformController.js";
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
router.get("/state", getState);
router.post("/commands", command);
export default router;
