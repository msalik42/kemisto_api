import { randomBytes } from "node:crypto";
import { Session, PlatformSession } from "../models/index.js";
import { digest } from "../utils/password.js";
import {
  cookieName,
  platformCookieName,
  cookieOptions,
} from "../config/session.js";
export async function createSession(account, realm = "business", transaction) {
  const token = randomBytes(32).toString("hex"),
    expiresAt = new Date(Date.now() + 8 * 3600000);
  const Model = realm === "platform" ? PlatformSession : Session;
  await Model.create(
    {
      tokenHash: digest(token),
      expiresAt,
      [realm === "platform" ? "platformAdminId" : "userId"]: account.id,
    },
    { transaction },
  );
  return token;
}
export function setSessionCookie(res, token, realm = "business") {
  res.cookie(realm === "platform" ? platformCookieName : cookieName, token, {
    ...cookieOptions,
    maxAge: 8 * 3600000,
  });
}
