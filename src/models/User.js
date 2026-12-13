import { DataTypes } from "sequelize";
import db from "../config/database.js";
const id = () => ({
  type: DataTypes.INTEGER.UNSIGNED,
  primaryKey: true,
  autoIncrement: true,
});
const User = db.define("User", {
  id: id(),
  email: { type: DataTypes.STRING(254), unique: true, allowNull: false },
  name: DataTypes.STRING(160),
  phone: DataTypes.STRING(20),
  phoneVerifiedAt: DataTypes.DATE,
  whatsappConsentAt: DataTypes.DATE,
  firebaseUid: { type: DataTypes.STRING(128), allowNull: true, unique: true },
  role: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "Owner" },
  status: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: "Active",
  },
  passwordHash: { type: DataTypes.STRING(300), allowNull: false },
});

export default User;
