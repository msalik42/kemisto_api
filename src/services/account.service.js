import { randomBytes } from "node:crypto";
import { Op } from "sequelize";
import nodemailer from "nodemailer";
import db from "../config/database.js";
import { logError } from "../utils/logger.js";
import {
  AccountToken,
  MailMessage,
  User,
  PlatformAdmin,
  Session,
  PlatformSession,
} from "../models/index.js";
import { digest, hashPassword, verifyPassword } from "../utils/password.js";
import { fail } from "../utils/response.js";
export async function queueAccountMail(account, realm, purpose, transaction) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 3600000);
  await AccountToken.create(
    {
      tokenHash: digest(token),
      realm,
      purpose,
      accountId: account.id,
      expiresAt,
    },
    { transaction },
  );
  const origin =
    realm === "platform"
      ? process.env.SUPERADMIN_ORIGIN
      : process.env.ADMIN_ORIGIN;
  const link = origin + "/recovery?token=" + token + "&purpose=" + purpose;
  await MailMessage.create(
    {
      recipient: account.email,
      subject:
        purpose === "invite"
          ? "Your Kemisto staff invitation"
          : "Reset your Kemisto password",
      body: "Open this link within one hour: " + link,
    },
    { transaction },
  );
  return { link, expiresAt };
}
export async function requestRecovery(email, realm) {
  const Model = realm === "platform" ? PlatformAdmin : User;
  const account = await Model.findOne({ where: { email } });
  if (account)
    await db.transaction((transaction) =>
      queueAccountMail(account, realm, "reset", transaction),
    );
}
export async function acceptAccountToken(input, realm) {
  const hash = await hashPassword(input.password);
  await db.transaction(async (transaction) => {
    const token = await AccountToken.findOne({
      where: {
        tokenHash: digest(input.token),
        realm,
        usedAt: null,
        expiresAt: { [Op.gt]: new Date() },
      },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!token) throw fail(422, "This link is invalid or has expired.");
    const Model = realm === "platform" ? PlatformAdmin : User;
    const account = await Model.findByPk(token.accountId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (
      !account ||
      (realm === "business" &&
        token.purpose === "invite" &&
        account.status !== "Invited")
    )
      throw fail(422, "This link is no longer valid.");
    await account.update(
      {
        passwordHash: hash,
        ...(realm === "business" ? { status: "Active" } : {}),
      },
      { transaction },
    );
    await AccountToken.update(
      { usedAt: new Date() },
      { where: { accountId: account.id, realm, usedAt: null }, transaction },
    );
    const Sessions = realm === "platform" ? PlatformSession : Session;
    await Sessions.destroy({
      where: {
        [realm === "platform" ? "platformAdminId" : "userId"]: account.id,
      },
      transaction,
    });
  });
}
export async function deliverMail() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_FROM)
    return { configured: false, sent: 0 };
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  });
  let sent = 0;
  const pending = await MailMessage.findAll({
    where: { sentAt: null, attempts: { [Op.lt]: 5 } },
    limit: 20,
    order: [["createdAt", "ASC"]],
  });
  for (const mail of pending) {
    try {
      await transport.sendMail({
        from: process.env.SMTP_FROM,
        to: mail.recipient,
        subject: mail.subject,
        text: mail.body,
      });
      await mail.update({
        sentAt: new Date(),
        body: "Delivered",
        attempts: mail.attempts + 1,
      });
      sent++;
    } catch (error) {
      await mail.increment("attempts");
      logError("Mail delivery failed", error, {
        code: error?.code || "SMTP_ERROR",
      });
    }
  }
  return { configured: true, sent };
}

export async function changeOwnPassword(account, input, realm) {
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (transaction) => {
    const Model = realm === "platform" ? PlatformAdmin : User;
    const locked = await Model.findByPk(account.id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (
      !locked ||
      !(await verifyPassword(input.currentPassword, locked.passwordHash))
    )
      throw fail(422, "Current password is incorrect.");
    await locked.update({ passwordHash }, { transaction });
    const Sessions = realm === "platform" ? PlatformSession : Session;
    await Sessions.destroy({
      where: {
        [realm === "platform" ? "platformAdminId" : "userId"]: locked.id,
      },
      transaction,
    });
    await AccountToken.update(
      { usedAt: new Date() },
      { where: { accountId: locked.id, realm, usedAt: null }, transaction },
    );
    const { createSession } = await import("./session.service.js");
    return createSession(locked, realm, transaction);
  });
}
