import { randomBytes } from "node:crypto";
import db from "../config/database.js";
import { Business, Pharmacy, User, AuditEvent } from "../models/index.js";
import { createBusinessSchema } from "../utils/platformValidation.js";
import { hashPassword } from "../utils/password.js";
import { queueAccountMail } from "./account.service.js";
import { fail } from "../utils/response.js";
import { workspaceState } from "./workspace.service.js";

export async function createBusinessAccount(body, { realm, actor }) {
  if (realm !== "platform" || !actor?.active || !actor.id)
    throw fail(403, "Superadmin access is required.");
  const input = createBusinessSchema.parse(body);
  let loginUrl;
  try {
    const origin = new URL(process.env.ADMIN_ORIGIN);
    if (
      !["https:", "http:"].includes(origin.protocol) ||
      origin.username ||
      origin.password
    )
      throw new Error();
    loginUrl = new URL("/login", origin).href;
  } catch {
    throw fail(503, "Business Admin origin is not configured.");
  }
  const passwordHash = await hashPassword(
    input.accessMethod === "password"
      ? input.password
      : randomBytes(48).toString("hex"),
  );
  return db.transaction(async (transaction) => {
    if (
      await User.findOne({
        where: { email: input.ownerEmail },
        attributes: ["id"],
        transaction,
      })
    )
      throw fail(409, "An account with this owner email already exists.");
    if (
      await Pharmacy.findOne({
        where: { slug: input.slug },
        attributes: ["id"],
        transaction,
      })
    )
      throw fail(409, "That website address is already taken.");
    const business = await Business.create(
      { name: input.pharmacyName },
      { transaction },
    );
    const pharmacy = await Pharmacy.create(
      {
        name: input.pharmacyName,
        slug: input.slug,
        businessId: business.id,
        phone: input.phone,
        city: input.city,
        email: "",
        published: false,
        suspended: false,
        settings: { plan: input.plan, template: "Emerald Healthcare" },
      },
      { transaction },
    );
    const owner = await User.create(
      {
        name: input.ownerName,
        email: input.ownerEmail,
        phone: input.phone,
        passwordHash,
        businessId: business.id,
        pharmacyId: pharmacy.id,
        role: "Owner",
        status: input.accessMethod === "invite" ? "Invited" : "Active",
        phoneVerifiedAt: null,
        whatsappConsentAt: null,
      },
      { transaction },
    );
    const invitation =
      input.accessMethod === "invite"
        ? await queueAccountMail(owner, "business", "invite", transaction)
        : null;
    await AuditEvent.create(
      {
        pharmacyId: pharmacy.id,
        actor: actor.email,
        action:
          "Business created by superadmin; owner " +
          owner.email +
          "; access " +
          input.accessMethod,
      },
      { transaction },
    );
    // No business or platform session is created. The caller remains superadmin.
    const created = {
      businessId: String(business.id),
      pharmacyId: String(pharmacy.id),
      ownerId: String(owner.id),
      ownerEmail: owner.email,
      pharmacyName: pharmacy.name,
      slug: pharmacy.slug,
      status: owner.status,
      loginUrl,
      ...(invitation
        ? {
            setupLink: invitation.link,
            expiresAt: invitation.expiresAt.toISOString(),
            emailDeliveryConfigured: !!(
              process.env.SMTP_HOST && process.env.SMTP_FROM
            ),
          }
        : {}),
    };
    return {
      ...(await workspaceState(actor, true, transaction)),
      created,
      message: invitation
        ? "Business created. Owner setup link is ready."
        : "Business account created. The owner can sign in.",
    };
  });
}
