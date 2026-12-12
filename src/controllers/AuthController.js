import db from "../config/database.js";
import { Business, Pharmacy, User, PlatformAdmin } from "../models/index.js";
import { credentials, registration } from "../utils/validation.js";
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
    register: async (req, res) => {
      if (realm !== "business") throw fail(404, "Endpoint not found.");
      const input = registration.parse(req.body),
        passwordHash = await hashPassword(input.password);
      const result = await db.transaction(async (transaction) => {
        const business = await Business.create(
          { name: input.name },
          { transaction },
        );
        const pharmacy = await Pharmacy.create(
          { name: input.name, slug: input.slug, businessId: business.id },
          { transaction },
        );
        const user = await User.create(
          {
            name: input.name,
            email: input.email,
            passwordHash,
            pharmacyId: pharmacy.id,
            businessId: business.id,
            role: "Owner",
            status: "Active",
          },
          { transaction },
        );
        return {
          user,
          token: await createSession(user, "business", transaction),
        };
      });
      setSessionCookie(res, result.token);
      res.status(201).json(identity(result.user));
    },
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
