import { createHmac, timingSafeEqual, randomInt } from "node:crypto";
export const OTP_LIFETIME_MS = 5 * 60000;
export const OTP_RESEND_MS = 60000;
export const OTP_ATTEMPTS = 5;
export function normalisePhone(value) {
  if (typeof value !== "string") return null;
  let phone = value.trim().replace(/[\s()-]/g, "");
  if (/^[6-9]\d{9}$/.test(phone)) phone = "+91" + phone;
  else if (/^91[6-9]\d{9}$/.test(phone)) phone = "+" + phone;
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}
export const newOtp = () => String(randomInt(0, 1000000)).padStart(6, "0");
export const otpDigest = (challengeId, code, secret) =>
  createHmac("sha256", secret)
    .update(challengeId + ":" + code)
    .digest("hex");
export function matchesOtp(challengeId, code, digest, secret) {
  if (!/^\d{6}$/.test(code) || !/^[a-f0-9]{64}$/.test(digest)) return false;
  return timingSafeEqual(
    Buffer.from(otpDigest(challengeId, code, secret), "hex"),
    Buffer.from(digest, "hex"),
  );
}
