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
export const subdomainLimiter = rateLimit({
  windowMs: 60000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    message: "Too many address checks. Please wait a minute and try again.",
  },
});
export const publicSearchLimiter = rateLimit({
  windowMs: 60000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    message: "Too many searches. Please wait a minute and try again.",
  },
});
export const otpLimiter = rateLimit({
  windowMs: 900000,
  limit: 15,
  keyGenerator: (req) =>
    ipKeyGenerator(req.ip) +
    ":" +
    createHash("sha256")
      .update(String(req.body?.challengeId || "").slice(0, 64))
      .digest("hex"),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    message: "Too many verification requests. Please wait and try again.",
  },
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
export const platformProvisionLimiter = rateLimit({
  windowMs: 3600000,
  limit: 30,
  keyGenerator: (req) => String(req.owner.id),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many new accounts. Please try again later." },
});
export const qrGenerationLimiter = rateLimit({
  windowMs: 3600000,
  limit: 30,
  keyGenerator: (req) => String(req.owner.id),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    message: "Too many QR generation requests. Please try again later.",
  },
});
export const qrPrintLimiter = rateLimit({
  windowMs: 60000,
  limit: 20,
  keyGenerator: (req) => req.realm + ":" + req.owner.id,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    message: "Too many print requests. Please wait a minute and try again.",
  },
});

export const partnerApplicationLimiter = rateLimit({
  windowMs: 3600000,
  limit: 5,
  keyGenerator: accountKey,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many applications. Please try again later." },
});
