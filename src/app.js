import express from "express";
import helmet from "helmet";
import routes from "./routes/index.js";
import { generalLimiter } from "./config/rateLimiters.js";
import errorHandler from "./handlers/errorHandler.js";
import { fail } from "./utils/response.js";
import { Pharmacy } from "./models/index.js";
import { Op } from "sequelize";
export const app = express();
app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "12mb" }));
app.use(generalLimiter);
app.use(async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    ["GET", "HEAD", "OPTIONS"].includes(req.method) ||
    req.path === "/agent/inventory" ||
    // Public, read-only search accepts coordinates in the body, never a URL.
    req.path === "/public/medicine-search"
  )
    return next();
  if (/^\/public\/stores\/[^/]+\/events$/.test(req.path)) {
    const slug = req.path.split("/")[3];
    let origin;
    try {
      origin = new URL(req.get("origin"));
    } catch {
      throw fail(403, "Untrusted request origin.");
    }
    const tenantHost = slug + "." + (process.env.BASE_DOMAIN || "localhost");
    if (origin.hostname !== tenantHost) {
      const store = await Pharmacy.findOne({
        where: {
          slug,
          customDomain: origin.hostname,
          published: true,
          suspended: false,
          domainVerifiedAt: { [Op.ne]: null },
        },
      });
      if (!store) throw fail(403, "Untrusted request origin.");
    }
  } else {
    const expected = req.path.startsWith("/platform")
      ? process.env.SUPERADMIN_ORIGIN
      : req.path === "/public/partner-applications"
        ? process.env.LANDING_ORIGIN ||
          (process.env.NODE_ENV !== "production"
            ? "http://localhost:3000"
            : undefined)
        : process.env.ADMIN_ORIGIN;
    if (!expected || req.get("origin") !== expected)
      throw fail(403, "Untrusted request origin.");
  }
  next();
});
app.use(routes);
app.use((req, res) => res.status(404).json({ message: "Endpoint not found." }));
app.use(errorHandler);
