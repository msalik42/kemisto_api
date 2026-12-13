import db from "../config/database.js";
import { User, PlatformAdmin } from "../models/index.js";
import { credentials } from "../utils/validation.js";
import {
  hashPassword,
  verifyPassword,
  dummyPasswordHash,
} from "../utils/password.js";
import {
  createSession,
  setSessionCookie,
} from "../services/session.service.js";
import {
  cookieName,
  platformCookieName,
  cookieOptions,
} from "../config/session.js";
import { fail } from "../utils/response.js";
const identity = (account) => ({
  id: String(account.id),
  email: account.email,
  role: account.role || "Superadmin",
  name: account.name || account.email,
});
export default function AuthController(realm = "business") {
  return {
    login: async (req, res) => {
      const input = credentials.strict().parse(req.body),
        Model = realm === "platform" ? PlatformAdmin : User;
      const result = await db.transaction(async (transaction) => {
        const account = await Model.findOne({
          where: { email: input.email },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        const valid = await verifyPassword(
          input.password,
          account?.passwordHash || dummyPasswordHash,
        );
        if (
          !valid ||
          !account ||
          (realm === "platform"
            ? !account.active
            : account.status !== "Active") ||
          (realm === "business" &&
            !["Owner", "Manager", "Viewer"].includes(account.role))
        )
          throw fail(401, "Email or password is incorrect.");
        if (!account.passwordHash.startsWith("scrypt$"))
          await account.update(
            { passwordHash: await hashPassword(input.password) },
            { transaction },
          );
        return {
          account,
          token: await createSession(account, realm, transaction),
        };
      });
      setSessionCookie(res, result.token, realm);
      res.json(identity(result.account));
    },
    me: async (req, res) => res.json(identity(req.owner)),
    logout: async (req, res) => {
      await req.session.destroy();
      res.clearCookie(
        realm === "platform" ? platformCookieName : cookieName,
        cookieOptions,
      );
      res.status(204).end();
    },
  };
}
