import { randomBytes } from "node:crypto";
import { Op } from "sequelize";
import db from "../config/database.js";
import {
  Business,
  Pharmacy,
  User,
  RegistrationChallenge,
} from "../models/index.js";
import {
  registration,
  registrationWithoutOtp,
  googleRegistrationWithoutOtp,
} from "../utils/validation.js";
import { phoneOtpRequired } from "../config/registration.js";
import { firebaseIdentity } from "./firebase.service.js";
import { hashPassword } from "../utils/password.js";
import { fail } from "../utils/response.js";
import {
  OTP_LIFETIME_MS,
  OTP_RESEND_MS,
  OTP_ATTEMPTS,
  newOtp,
  otpDigest,
  matchesOtp,
} from "../utils/registrationOtp.js";
import {
  sendRegistrationOtp,
  whatsappConfiguration,
} from "./whatsapp.service.js";
import { createSession } from "./session.service.js";

function secret() {
  const key = process.env.REGISTRATION_OTP_SECRET;
  if (!key || key.length < 32)
    throw fail(
      503,
      "Registration verification is not configured. Please contact support.",
    );
  return key;
}
async function ensureAvailable({ slug, email }, transaction) {
  if (
    await Pharmacy.findOne({ where: { slug }, attributes: ["id"], transaction })
  )
    throw fail(
      409,
      "That website address is already taken. Choose another subdomain.",
    );
  if (await User.findOne({ where: { email }, attributes: ["id"], transaction }))
    throw fail(
      409,
      "An account with this email already exists. Please sign in.",
    );
}
function response(challenge) {
  return {
    challengeId: challenge.id,
    phone:
      challenge.phone.slice(0, -4).replace(/\d/g, "•") +
      challenge.phone.slice(-4),
    expiresAt: challenge.expiresAt.toISOString(),
    resendAt: new Date(
      challenge.sentAt.getTime() + OTP_RESEND_MS,
    ).toISOString(),
    message: "Verification code sent through WhatsApp.",
  };
}
export async function beginRegistration(body) {
  const isGoogle = !!body && Object.hasOwn(body, "idToken");
  const requiresOtp = !isGoogle && phoneOtpRequired();
  let input;
  if (isGoogle) {
    const parsed = googleRegistrationWithoutOtp.parse(body);
    const identity = await firebaseIdentity.verify(parsed.idToken);
    input = {
      name: parsed.name,
      slug: parsed.slug,
      phone: parsed.phone,
      whatsappConsent: parsed.whatsappConsent,
      email: identity.email,
      firebaseUid: identity.uid,
      password: randomBytes(48).toString("hex"),
    };
    if (
      await User.findOne({
        where: { firebaseUid: identity.uid },
        attributes: ["id"],
      })
    )
      throw fail(
        409,
        "An account with this Google identity already exists. Please sign in.",
      );
  } else
    input = (requiresOtp ? registration : registrationWithoutOtp).parse(body);
  if (!requiresOtp) {
    await ensureAvailable(input);
    const passwordHash = await hashPassword(input.password);
    return db.transaction(async (transaction) => {
      await ensureAvailable(input, transaction);
      return createOwner(
        { ...input, passwordHash },
        transaction,
        null,
        input.whatsappConsent ? new Date() : null,
      );
    });
  }
  whatsappConfiguration();
  const key = secret();
  await ensureAvailable(input);
  const passwordHash = await hashPassword(input.password),
    now = new Date();
  // Remove only expired pending registrations; existing users/businesses are untouched.
  await RegistrationChallenge.destroy({
    where: { expiresAt: { [Op.lt]: new Date(now.getTime() - 30 * 60000) } },
  });
  return db.transaction(async (transaction) => {
    const previous = await RegistrationChallenge.findOne({
      where: { phone: input.phone },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (previous?.sentAt && now - previous.sentAt < OTP_RESEND_MS)
      throw fail(
        429,
        "Please wait 60 seconds before requesting another WhatsApp code.",
      );
    if (previous) await previous.destroy({ transaction });
    const id = randomBytes(32).toString("hex"),
      code = newOtp();
    const challenge = await RegistrationChallenge.create(
      {
        id,
        name: input.name,
        email: input.email,
        slug: input.slug,
        phone: input.phone,
        passwordHash,
        firebaseUid: input.firebaseUid || null,
        otpHash: otpDigest(id, code, key),
        consentedAt: now,
        expiresAt: new Date(now.getTime() + OTP_LIFETIME_MS),
        attempts: 0,
      },
      { transaction },
    );
    await sendRegistrationOtp({ phone: input.phone, code });
    await challenge.update({ sentAt: now }, { transaction });
    return response(challenge);
  });
}
export async function resendRegistration(challengeId) {
  if (!phoneOtpRequired())
    throw fail(
      409,
      "Phone verification is disabled. Start registration again.",
    );
  whatsappConfiguration();
  const key = secret(),
    now = new Date();
  return db.transaction(async (transaction) => {
    const challenge = await RegistrationChallenge.findByPk(challengeId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (
      !challenge ||
      challenge.usedAt ||
      now - challenge.createdAt > 30 * 60000
    )
      throw fail(410, "This registration has expired. Start again.");
    if (challenge.sentAt && now - challenge.sentAt < OTP_RESEND_MS)
      throw fail(429, "Please wait 60 seconds before requesting another code.");
    let code;
    do {
      code = newOtp();
    } while (matchesOtp(challenge.id, code, challenge.otpHash, key));
    await sendRegistrationOtp({ phone: challenge.phone, code });
    await challenge.update(
      {
        otpHash: otpDigest(challenge.id, code, key),
        attempts: 0,
        sentAt: now,
        expiresAt: new Date(now.getTime() + OTP_LIFETIME_MS),
      },
      { transaction },
    );
    return response(challenge);
  });
}
export async function finishRegistration(challengeId, code) {
  if (!phoneOtpRequired())
    throw fail(
      409,
      "Phone verification is disabled. Start registration again.",
    );
  const key = secret(),
    now = new Date();
  const result = await db.transaction(async (transaction) => {
    const challenge = await RegistrationChallenge.findByPk(challengeId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!challenge || challenge.usedAt)
      return {
        error: fail(
          410,
          "This registration has expired or was already completed. Start again.",
        ),
      };
    if (challenge.expiresAt <= now)
      return {
        error: fail(
          410,
          "Your verification code has expired. Request a new code.",
        ),
      };
    if (challenge.attempts >= OTP_ATTEMPTS)
      return {
        error: fail(
          429,
          "Too many incorrect codes. Request a new code and try again.",
        ),
      };
    if (!matchesOtp(challenge.id, code, challenge.otpHash, key)) {
      await challenge.update(
        { attempts: challenge.attempts + 1 },
        { transaction },
      );
      return {
        error: fail(
          422,
          "The verification code is incorrect. Please try again.",
        ),
      };
    }
    await ensureAvailable(challenge, transaction);
    const result = await createOwner(
      challenge,
      transaction,
      now,
      challenge.consentedAt,
    );
    await challenge.update(
      { usedAt: now, otpHash: "", passwordHash: "" },
      { transaction },
    );
    return result;
  });
  if (result.error) throw result.error;
  return result;
}

async function createOwner(
  input,
  transaction,
  phoneVerifiedAt,
  whatsappConsentAt,
) {
  const business = await Business.create({ name: input.name }, { transaction });
  const pharmacy = await Pharmacy.create(
    {
      name: input.name,
      slug: input.slug,
      phone: input.phone,
      businessId: business.id,
    },
    { transaction },
  );
  const user = await User.create(
    {
      name: input.name,
      email: input.email,
      phone: input.phone,
      phoneVerifiedAt,
      whatsappConsentAt,
      passwordHash: input.passwordHash,
      firebaseUid: input.firebaseUid || null,
      pharmacyId: pharmacy.id,
      businessId: business.id,
      role: "Owner",
      status: "Active",
    },
    { transaction },
  );
  return { user, token: await createSession(user, "business", transaction) };
}
