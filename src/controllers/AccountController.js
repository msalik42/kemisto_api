import { setSessionCookie } from "../services/session.service.js";
import { z } from "zod";
import {
  requestRecovery,
  acceptAccountToken,
  changeOwnPassword,
} from "../services/account.service.js";
const email = z
  .object({
    email: z
      .string()
      .trim()
      .email()
      .max(254)
      .transform((s) => s.toLowerCase()),
  })
  .strict();
const reset = z
  .object({
    token: z.string().regex(/^[a-f0-9]{64}$/),
    password: z.string().min(12).max(128),
  })
  .strict();
export default function AccountController(realm) {
  return {
    change: async (req, res) => {
      const input = z
        .object({
          currentPassword: z.string().min(1).max(128),
          password: z.string().min(12).max(128),
        })
        .strict()
        .parse(req.body);
      const token = await changeOwnPassword(req.owner, input, realm);
      setSessionCookie(res, token, realm);
      res.json({
        message: "Password changed. Other sessions have been signed out.",
      });
    },
    forgot: async (req, res) => {
      await requestRecovery(email.parse(req.body).email, realm);
      res.json({
        message:
          "If this account exists, recovery instructions have been queued for delivery.",
      });
    },
    reset: async (req, res) => {
      await acceptAccountToken(reset.parse(req.body), realm);
      res.json({ message: "Your password has been set. Please sign in." });
    },
  };
}
