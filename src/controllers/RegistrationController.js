import { z } from "zod";
import {
  beginRegistration,
  finishRegistration,
  resendRegistration,
} from "../services/registration.service.js";
import { setSessionCookie } from "../services/session.service.js";
import { phoneOtpRequired } from "../config/registration.js";
const challenge = z
  .object({ challengeId: z.string().regex(/^[a-f0-9]{64}$/) })
  .strict();
export const options = async (req, res) =>
  res
    .set("Cache-Control", "no-store")
    .json({ phoneOtpRequired: phoneOtpRequired() });
export const start = async (req, res) => {
  const result = await beginRegistration(req.body);
  if (!result.user) return res.status(202).json(result);
  setSessionCookie(res, result.token);
  res
    .status(201)
    .json({
      registrationComplete: true,
      id: String(result.user.id),
      email: result.user.email,
      role: result.user.role,
      name: result.user.name,
    });
};
export const resend = async (req, res) => {
  const input = challenge.parse(req.body);
  res.json(await resendRegistration(input.challengeId));
};
export const verify = async (req, res) => {
  const input = challenge
    .extend({
      code: z.string().regex(/^\d{6}$/, "Enter the 6-digit verification code."),
    })
    .parse(req.body);
  const { user, token } = await finishRegistration(
    input.challengeId,
    input.code,
  );
  setSessionCookie(res, token);
  res.status(201).json({
    id: String(user.id),
    email: user.email,
    role: user.role,
    name: user.name,
  });
};
