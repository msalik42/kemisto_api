import { DataTypes } from "sequelize";
import db from "../config/database.js";
export default db.define(
  "QrCodeAssignmentHistory",
  {
    id: {
      type: DataTypes.INTEGER.UNSIGNED,
      primaryKey: true,
      autoIncrement: true,
    },
    qrCodeId: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      references: { model: "qr_codes", key: "id" },
      onDelete: "RESTRICT",
    },
    previousPharmacyId: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
      references: { model: "pharmacies", key: "id" },
      onDelete: "RESTRICT",
    },
    pharmacyId: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
      references: { model: "pharmacies", key: "id" },
      onDelete: "RESTRICT",
    },
    previousStatus: DataTypes.STRING(16),
    status: { type: DataTypes.STRING(16), allowNull: false },
    actorId: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
      references: { model: "platform_admins", key: "id" },
      onDelete: "SET NULL",
    },
    actorEmail: { type: DataTypes.STRING(254), allowNull: false },
  },
  {
    tableName: "qr_code_assignment_history",
    updatedAt: false,
    indexes: [{ fields: ["qr_code_id", "created_at"] }],
  },
);
