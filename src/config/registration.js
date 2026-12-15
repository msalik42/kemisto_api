// Verification stays enabled unless explicitly disabled by the server operator.
export const phoneOtpRequired = () =>
  process.env.REGISTRATION_PHONE_OTP_ENABLED !== "false";
