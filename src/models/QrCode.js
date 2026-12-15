import { DataTypes } from "sequelize";
import db from "../config/database.js";
export default db.define(
  "QrCode",
  {
    id: {
      type: DataTypes.INTEGER.UNSIGNED,
      primaryKey: true,
      autoIncrement: true,
    },
    code: { type: DataTypes.STRING(16), allowNull: false, unique: true },
    pharmacyId: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
      references: { model: "pharmacies", key: "id" },
      onDelete: "RESTRICT",
    },
    status: {
      type: DataTypes.STRING(16),
      allowNull: false,
      defaultValue: "Unassigned",
    },
    revision: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 0,
    },
    assignedBy: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
      references: { model: "platform_admins", key: "id" },
      onDelete: "SET NULL",
    },
    assignedAt: { type: DataTypes.DATE, allowNull: true },
  },
  {
    tableName: "qr_codes",
    indexes: [{ fields: ["pharmacy_id"] }, { fields: ["status"] }],
  },
);
