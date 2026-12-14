import { DataTypes } from "sequelize";
import db from "../config/database.js";
export default db.define(
  "PartnerApplication",
  {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4,
    },
    submissionKey: { type: DataTypes.UUID, allowNull: false, unique: true },
    requestHash: { type: DataTypes.CHAR(64), allowNull: false },
    reference: { type: DataTypes.STRING(32), allowNull: false, unique: true },
    fullName: { type: DataTypes.STRING(120), allowNull: false },
    email: { type: DataTypes.STRING(254), allowNull: false, unique: true },
    phone: { type: DataTypes.STRING(16), allowNull: false },
    countryId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: "geo_country", key: "id" },
    },
    stateId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: "geo_state", key: "id" },
    },
    cityId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: "geo_city", key: "id" },
    },
    cityName: { type: DataTypes.STRING(255), allowNull: false },
    locality: DataTypes.STRING(160),
    pincode: DataTypes.STRING(6),
    coverage: DataTypes.STRING(500),
    experience: { type: DataTypes.STRING(40), allowNull: false },
    skills: { type: DataTypes.JSON, allowNull: false },
    hasLaptop: { type: DataTypes.BOOLEAN, allowNull: false },
    canTravel: { type: DataTypes.BOOLEAN, allowNull: false },
    availability: { type: DataTypes.STRING(40), allowNull: false },
    introduction: { type: DataTypes.TEXT, allowNull: false },
    consentAt: { type: DataTypes.DATE, allowNull: false },
    consentVersion: { type: DataTypes.STRING(20), allowNull: false },
    status: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: "New",
    },
    internalNotes: DataTypes.TEXT,
    interviewAt: DataTypes.DATE,
    reviewedAt: DataTypes.DATE,
    reviewedBy: {
      type: DataTypes.INTEGER.UNSIGNED,
      references: { model: "platform_admins", key: "id" },
    },
    revision: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 0,
    },
  },
  {
    tableName: "partner_applications",
    indexes: [{ fields: ["status", "city_id", "created_at"] }],
  },
);
