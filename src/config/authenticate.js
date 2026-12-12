import { Op } from "sequelize";
import {
  Session,
  User,
  PlatformSession,
  PlatformAdmin,
} from "../models/index.js";
import { cookieName, platformCookieName } from "./session.js";
import { digest } from "../utils/password.js";
import { fail } from "../utils/response.js";
export function requireSession(realm = "business") {
  return async (req, res, next) => {
    const name = realm === "platform" ? platformCookieName : cookieName;
    const cookie = (req.get("cookie") || "")
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(name + "="));
    const token = cookie?.slice(name.length + 1);
    if (!token || !/^[a-f0-9]{64}$/.test(token))
      throw fail(401, "Please sign in.");
    const Model = realm === "platform" ? PlatformSession : Session,
      Account = realm === "platform" ? PlatformAdmin : User;
    const session = await Model.findOne({
      where: { tokenHash: digest(token), expiresAt: { [Op.gt]: new Date() } },
      include: [Account],
    });
    const account = session?.[realm === "platform" ? "PlatformAdmin" : "User"];
    if (
      !account ||
      (realm === "platform" ? !account.active : account.status !== "Active")
    )
      throw fail(401, "Your session has expired. Please sign in.");
    if (
      realm === "business" &&
      (!account.businessId ||
        !["Owner", "Manager", "Viewer"].includes(account.role))
    )
      throw fail(403, "This account has no business access.");
    req.owner = account;
    req.session = session;
    req.realm = realm;
    next();
  };
}
export function requireOwner(req, res, next) {
  if (req.owner.role !== "Owner") throw fail(403, "Owner access is required.");
  next();
}
export default requireSession();
