import {
  subscriptionPlan,
  subscriptionRequestSubject,
} from "../config/subscription.js";
import { Op } from "sequelize";
import { randomBytes } from "node:crypto";
import db from "../config/database.js";
import {
  Business,
  Pharmacy,
  User,
  Medicine,
  Licence,
  Pharmacist,
  SupportTicket,
  AuditEvent,
  Invoice,
  Session,
} from "../models/index.js";
import { ensureStoreCapacity } from "./business-limits.service.js";
import { fail } from "../utils/response.js";
import {
  branchSchema,
  storePatch,
  resources,
  staffSchema,
  ticketSchema,
  batchSchema,
} from "../utils/workspaceValidation.js";
import { hashPassword } from "../utils/password.js";
const Models = {
  medicines: Medicine,
  licences: Licence,
  pharmacists: Pharmacist,
};
const settingDefaults = {
  template: "Emerald Healthcare",
  plan: subscriptionPlan.name,
  logo: "",
  storePhoto: "",
  openingHours: null,
  location: null,
  qrCode: null,
  sync: {
    software: "",
    connected: false,
    automatic: false,
    last: "",
    status: "Not connected",
  },
};
const id = (row) => String(row.id);
export async function workspaceState(account, platform = false, transaction) {
  const stores = await Pharmacy.findAll({
    where: platform ? {} : { businessId: account.businessId },
    order: [["id", "ASC"]],
    transaction,
  });
  const pharmacyIds = stores.map((s) => s.id),
    where = { pharmacyId: { [Op.in]: pharmacyIds } };
  const [medicines, licences, pharmacists, staff, tickets, invoices, activity] =
    await Promise.all([
      Medicine.findAll({ where, transaction }),
      Licence.findAll({ where, transaction }),
      Pharmacist.findAll({ where, transaction }),
      User.findAll({
        where: platform ? {} : { businessId: account.businessId },
        attributes: [
          "id",
          "name",
          "email",
          "role",
          "status",
          "businessId",
          "pharmacyId",
        ],
        transaction,
      }),
      SupportTicket.findAll({
        where,
        order: [["createdAt", "DESC"]],
        transaction,
      }),
      Invoice.findAll({ where, order: [["createdAt", "DESC"]], transaction }),
      AuditEvent.findAll({
        where,
        order: [["createdAt", "DESC"]],
        limit: 100,
        transaction,
      }),
    ]);
  const businesses = await Business.findAll({
    where: platform ? {} : { id: account.businessId },
    attributes: ["id", "name", "storeLimit", "revision"],
    order: [["id", "ASC"]],
    transaction,
  });
  const data = {
    subscriptionPlan,
    businesses: businesses.map((b) => ({
      id: id(b),
      name: b.name,
      storeLimit: b.storeLimit ?? 1,
      recordVersion: String(b.revision ?? 0),
      storeCount: stores.filter((s) => s.businessId === b.id).length,
    })),
    version: 1,
    stores: stores.map((s) => {
      const settings = { ...settingDefaults, ...(s.settings || {}) };
      return {
        id: id(s),
        businessId: String(s.businessId),
        recordVersion: String(s.recordRevision),
        name: s.name,
        slug: s.slug,
        description: s.description || "",
        address: s.address || "",
        city: s.city || "",
        phone: s.phone || "",
        email: s.email || "",
        hours: s.hours || "",
        published: s.published,
        suspended: s.suspended,
        ...settings,
        plan: subscriptionPlan.name,
        domain: s.customDomain || "",
        domainStatus: s.domainVerifiedAt
          ? "Verified"
          : s.customDomain
            ? "Pending DNS verification"
            : "Not connected",
        medicines: medicines
          .filter((m) => m.pharmacyId === s.id)
          .map((m) => ({
            id: id(m),
            name: m.name,
            sku: m.sku,
            pack: m.pack || "",
            quantity: m.quantity,
            price: Number(m.price || 0),
          })),
        licences: licences
          .filter((m) => m.pharmacyId === s.id)
          .map((m) => ({
            id: id(m),
            number: m.number,
            holder: m.holder,
            premises: m.premises || "",
            visible: m.visible,
          })),
        pharmacists: pharmacists
          .filter((m) => m.pharmacyId === s.id)
          .map((m) => ({
            id: id(m),
            name: m.name,
            qualification: m.qualification || "",
            registration: m.registration,
            photo: m.photo || "",
            visible: m.visible,
          })),
        staff: staff
          .filter((m) => m.businessId === s.businessId)
          .map((m) => ({
            id: id(m),
            name: m.name || m.email,
            email: m.email,
            role: m.role,
            status: m.status,
          })),
      };
    }),
    tickets: tickets.map((t) => ({
      id: id(t),
      recordVersion: String(t.recordRevision),
      storeId: String(t.pharmacyId),
      subject: t.subject,
      message: t.message,
      status: t.status,
    })),
    invoices: invoices.map((t) => ({
      id: id(t),
      storeId: String(t.pharmacyId),
      plan: t.plan,
      amount: Number(t.amount),
      date: t.createdAt.toISOString(),
      status: t.status,
    })),
    activity: activity.map((t) => ({
      id: id(t),
      storeId: String(t.pharmacyId),
      action: t.action,
      date: t.createdAt.toISOString(),
    })),
  };
  const business = platform
    ? null
    : await Business.findByPk(account.businessId, { transaction });
  return {
    data,
    revision: business?.revision ?? 0,
    websiteBaseDomain: process.env.BASE_DOMAIN || "kemisto.com",
    storefrontOrigin:
      process.env.STOREFRONT_ORIGIN ||
      ((process.env.BASE_DOMAIN || "kemisto.com") === "localhost"
        ? "http://localhost:3002"
        : "https://" + (process.env.BASE_DOMAIN || "kemisto.com")),
    user: {
      id: id(account),
      email: account.email,
      role: platform ? "Superadmin" : account.role,
    },
  };
}
async function ownedStore(
  account,
  storeId,
  transaction,
  allowSuspended = false,
) {
  if (!/^\d+$/.test(storeId || "")) throw fail(404, "Pharmacy not found.");
  const store = await Pharmacy.findOne({
    where: { id: storeId, businessId: account.businessId },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (!store) throw fail(404, "Pharmacy not found.");
  if (store.suspended && !allowSuspended)
    throw fail(403, "This pharmacy is suspended. Contact support.");
  return store;
}
export async function applyBusinessCommands(account, payload) {
  if (account.role === "Viewer")
    throw fail(403, "This account has read-only access.");
  const { revision, operations } = batchSchema.parse(payload);
  if (operations.filter((op) => op.kind === "staff.create").length > 10)
    throw fail(422, "Invite up to 10 members per request.");
  return db.transaction(async (transaction) => {
    const business = await Business.findByPk(account.businessId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!business || business.revision !== revision)
      throw fail(409, "The workspace changed. Reload it before saving again.");
    let notice = "Changes saved.";
    for (const op of operations) {
      if (op.kind === "store.create") {
        if (account.role !== "Owner")
          throw fail(403, "Owner access is required.");
        const input = branchSchema.parse(op.data);
        await ensureStoreCapacity(business, transaction);
        const store = await Pharmacy.create(
          { ...input, businessId: account.businessId },
          { transaction },
        );
        await AuditEvent.create(
          {
            pharmacyId: store.id,
            action: "Pharmacy branch created",
            actor: account.email,
          },
          { transaction },
        );
        continue;
      }
      const store = await ownedStore(
        account,
        op.storeId,
        transaction,
        op.kind === "ticket.create",
      );
      if (op.kind === "subscription.request") {
        if (account.role !== "Owner")
          throw fail(403, "Owner access is required.");
        if (
          op.data !== undefined &&
          (typeof op.data !== "object" ||
            Array.isArray(op.data) ||
            op.data === null ||
            Object.keys(op.data).length)
        )
          throw fail(
            422,
            "Subscription prices and terms are controlled by Kemisto.",
          );
        const businessStores = await Pharmacy.findAll({
          where: { businessId: account.businessId },
          attributes: ["id"],
          transaction,
        });
        const existing = await SupportTicket.findOne({
          where: {
            pharmacyId: { [Op.in]: businessStores.map((s) => s.id) },
            subject: subscriptionRequestSubject,
            status: "Open",
          },
          transaction,
        });
        if (!existing)
          await SupportTicket.create(
            {
              pharmacyId: store.id,
              subject: subscriptionRequestSubject,
              message: `Owner ${account.email} requests ${subscriptionPlan.name} onboarding. Confirm ${subscriptionPlan.introductoryMonths}-month promotional eligibility (first ${subscriptionPlan.promotionLimit} stores); one-time registration INR ${subscriptionPlan.registrationFee} per branch, monthly subscription INR ${subscriptionPlan.introductoryMonthly} for the first ${subscriptionPlan.introductoryMonths} months, then from month ${subscriptionPlan.introductoryMonths + 1} INR ${subscriptionPlan.renewalMonthly} per month per branch. Payment arrangements must be confirmed during onboarding. No payment has been collected by this request.`,
              status: "Open",
            },
            { transaction },
          );
        notice = existing
          ? "An activation request is already open for your business."
          : "Activation request sent. Kemisto will contact you to confirm the offer and registration details.";
      } else if (op.kind === "store.update") {
        const input = storePatch.parse(op.data),
          settings = { ...settingDefaults, ...(store.settings || {}) };
        const {
          logo,
          storePhoto,
          openingHours,
          location,
          qrCode,
          template,
          plan,
          domain,
          ...profile
        } = input;
        if (
          input.published &&
          (!(profile.address ?? store.address) ||
            !(profile.phone ?? store.phone))
        )
          throw fail(422, "Add an address and phone number before publishing.");
        if (profile.slug !== undefined && profile.slug !== store.slug) {
          if (account.role !== "Owner")
            throw fail(
              403,
              "Only the business owner can change the website address.",
            );
          const taken = await Pharmacy.findOne({
            where: { slug: profile.slug },
            attributes: ["id"],
            transaction,
          });
          if (taken)
            throw fail(
              409,
              "That website address is already taken. Check another subdomain.",
            );
        }
        if (logo !== undefined) settings.logo = logo;
        if (storePhoto !== undefined) settings.storePhoto = storePhoto;
        if (openingHours !== undefined) settings.openingHours = openingHours;
        if (location !== undefined) settings.location = location;
        if (qrCode !== undefined) settings.qrCode = qrCode;
        if (template !== undefined) settings.template = template;
        if (plan !== undefined) settings.plan = subscriptionPlan.name;
        if (domain !== undefined && domain !== (store.customDomain || "")) {
          if (account.role !== "Owner")
            throw fail(403, "Owner access is required.");
          profile.customDomain = domain || null;
          profile.domainVerifiedAt = null;
          profile.domainToken = domain ? randomBytes(24).toString("hex") : null;
        }
        await store.update({ ...profile, settings }, { transaction });
      } else if (op.kind === "medicines.bulk") {
        const rows = op.data?.rows;
        if (!Array.isArray(rows) || !rows.length || rows.length > 10000)
          throw fail(422, "Import between 1 and 10,000 rows.");
        const records = await Medicine.findAll({
          where: { pharmacyId: store.id },
          transaction,
        });
        const byId = new Map(records.map((row) => [String(row.id), row]));
        const bySku = new Map(
          records.map((row) => [row.sku.toLowerCase(), row]),
        );
        const seen = new Set();
        const parsed = rows.map((row) => {
          const { id, ...fields } = row;
          const data = resources.medicines.parse(fields);
          if (seen.has(data.sku.toLowerCase()))
            throw fail(422, "Duplicate stock code in import.");
          seen.add(data.sku.toLowerCase());
          const existing = id
            ? byId.get(id)
            : bySku.get(data.sku.toLowerCase());
          if (id && !existing) throw fail(404, "Medicine not found.");
          if (
            bySku.has(data.sku.toLowerCase()) &&
            existing?.id !== bySku.get(data.sku.toLowerCase()).id
          )
            throw fail(409, "Stock code already exists.");
          return {
            ...data,
            ...(existing ? { id: existing.id } : {}),
            pharmacyId: store.id,
          };
        });
        await Medicine.bulkCreate(parsed, {
          transaction,
          updateOnDuplicate: [
            "name",
            "sku",
            "pack",
            "quantity",
            "price",
            "updatedAt",
          ],
        });
        await store.update({ stockUpdatedAt: new Date() }, { transaction });
      } else if (op.kind === "staff.create") {
        if (account.role !== "Owner")
          throw fail(403, "Owner access is required.");
        const input = staffSchema.parse(op.data);
        const member = await User.create(
          {
            ...input,
            businessId: account.businessId,
            pharmacyId: store.id,
            status: "Invited",
            passwordHash: await hashPassword(randomBytes(32).toString("hex")),
          },
          { transaction },
        );
        const { queueAccountMail } = await import("./account.service.js");
        await queueAccountMail(member, "business", "invite", transaction);
      } else if (op.kind === "staff.update" || op.kind === "staff.delete") {
        if (account.role !== "Owner")
          throw fail(403, "Owner access is required.");
        const member = await User.findOne({
          where: { id: op.id, businessId: account.businessId },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!member || member.role === "Owner")
          throw fail(403, "This account cannot be modified.");
        if (op.kind === "staff.delete") {
          await Session.destroy({ where: { userId: member.id }, transaction });
          await member.destroy({ transaction });
        } else {
          const input = staffSchema.parse(op.data);
          if (input.email !== member.email)
            throw fail(
              422,
              "Remove and reinvite a member to change their email.",
            );
          await member.update(
            { name: input.name, role: input.role },
            { transaction },
          );
          await Session.destroy({ where: { userId: member.id }, transaction });
        }
      } else if (op.kind === "ticket.create") {
        const ticket = ticketSchema.parse(op.data);
        if (ticket.subject === subscriptionRequestSubject)
          throw fail(
            422,
            "Use the owner-only subscription activation flow for this request.",
          );
        await SupportTicket.create(
          { ...ticket, pharmacyId: store.id },
          { transaction },
        );
      } else {
        const [resource, method] = op.kind.split(".");
        const Model = Models[resource];
        if (!Model || !["create", "update", "delete"].includes(method))
          throw fail(422, "Unsupported workspace operation.");
        const input =
          method === "delete" ? null : resources[resource].parse(op.data);
        if (method === "create")
          await Model.create(
            { ...input, pharmacyId: store.id },
            { transaction },
          );
        else {
          const row = await Model.findOne({
            where: { id: op.id, pharmacyId: store.id },
            transaction,
            lock: transaction.LOCK.UPDATE,
          });
          if (!row) throw fail(404, "Record not found.");
          if (method === "delete") await row.destroy({ transaction });
          else await row.update(input, { transaction });
        }
        if (resource === "medicines")
          await store.update({ stockUpdatedAt: new Date() }, { transaction });
      }
      await store.increment("recordRevision", { transaction });
      await AuditEvent.create(
        {
          pharmacyId: store.id,
          action: op.kind.replace(".", " "),
          actor: account.email,
        },
        { transaction },
      );
    }
    await business.increment("revision", { transaction });
    return {
      ...(await workspaceState(account, false, transaction)),
      message: notice,
    };
  });
}
