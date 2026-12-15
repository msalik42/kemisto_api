import db from "../config/database.js";
import { DataTypes } from "sequelize";
import * as models from "../models/index.js";
export async function authenticateDB() {
  await db.authenticate();
}
export async function syncDB() {
  // Explicit, additive migrations preserve existing rows; never force or alter tables.
  const ordered = [
    "GeoCountry",
    "GeoState",
    "GeoCity",
    "Business",
    "Pharmacy",
    "User",
    "Session",
    "Medicine",
    "Licence",
    "Pharmacist",
    "PlatformAdmin",
    "PartnerApplication",
    "PlatformSession",
    "SupportTicket",
    "AuditEvent",
    "Invoice",
    "AccountToken",
    "MailMessage",
    "DailyMetric",
    "AgentCredential",
    "SyncRun",
    "RegistrationChallenge",
    "QrCode",
    "QrCodeAssignmentHistory",
  ];
  for (const name of ordered) await models[name].sync();
  const q = db.getQueryInterface();
  const additions = {
    businesses: {
      store_limit: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 1,
      },
    },
    pharmacies: {
      record_revision: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
      },
      business_id: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        references: { model: "businesses", key: "id" },
      },
      suspended: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      settings: { type: DataTypes.JSON },
      custom_domain: { type: DataTypes.STRING(253), unique: true },
      domain_token: { type: DataTypes.STRING(64) },
      domain_verified_at: { type: DataTypes.DATE },
    },
    support_tickets: {
      record_revision: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
      },
    },
    users: {
      firebase_uid: {
        type: DataTypes.STRING(128),
        allowNull: true,
        unique: true,
      },
      phone: { type: DataTypes.STRING(20), allowNull: true },
      phone_verified_at: { type: DataTypes.DATE, allowNull: true },
      whatsapp_consent_at: { type: DataTypes.DATE, allowNull: true },
      business_id: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        references: { model: "businesses", key: "id" },
      },
      name: { type: DataTypes.STRING(160) },
      role: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: "Owner",
      },
      status: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: "Active",
      },
    },
    pharmacists: { photo: { type: DataTypes.TEXT("medium") } },
    registration_challenges: {
      firebase_uid: { type: DataTypes.STRING(128), allowNull: true },
    },
  };
  for (const [table, columns] of Object.entries(additions)) {
    const existing = await q.describeTable(table);
    for (const [column, definition] of Object.entries(columns))
      if (!existing[column]) await q.addColumn(table, column, definition);
  }
  const { Pharmacy, Business, User } = models;
  const legacy = await Pharmacy.findAll({ where: { businessId: null } });
  for (const pharmacy of legacy)
    await db.transaction(async (transaction) => {
      const business = await Business.create(
        { name: pharmacy.name },
        { transaction },
      );
      await pharmacy.update({ businessId: business.id }, { transaction });
      await User.update(
        { businessId: business.id },
        { where: { pharmacyId: pharmacy.id }, transaction },
      );
    });
}
export async function closeDB() {
  await db.close();
}
