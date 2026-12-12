import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { createHash } from "node:crypto";
const accountKey = (req) => {
  const email =
    typeof req.body?.email === "string"
      ? req.body.email.trim().toLowerCase().slice(0, 254)
      : "";
  return (
    ipKeyGenerator(req.ip) +
    ":" +
    createHash("sha256").update(email).digest("hex")
  );
};
export const generalLimiter = rateLimit({
  windowMs: 60000,
  limit: 600,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
export const authLimiter = rateLimit({
  windowMs: 900000,
  limit: 30,
  keyGenerator: accountKey,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
export const platformAuthLimiter = rateLimit({
  windowMs: 900000,
  limit: 10,
  keyGenerator: accountKey,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
export const recoveryLimiter = rateLimit({
  windowMs: 3600000,
  limit: 5,
  keyGenerator: accountKey,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
