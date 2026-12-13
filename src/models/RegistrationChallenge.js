import { DataTypes } from "sequelize";
import db from "../config/database.js";
const RegistrationChallenge = db.define(
  "RegistrationChallenge",
  {
    id: { type: DataTypes.STRING(64), primaryKey: true },
    name: { type: DataTypes.STRING(160), allowNull: false },
    slug: { type: DataTypes.STRING(63), allowNull: false },
    email: { type: DataTypes.STRING(254), allowNull: false },
    phone: { type: DataTypes.STRING(20), allowNull: false, unique: true },
    passwordHash: { type: DataTypes.STRING(300), allowNull: false },
    firebaseUid: { type: DataTypes.STRING(128), allowNull: true },
    otpHash: { type: DataTypes.STRING(64), allowNull: false },
    attempts: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 0,
    },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    sentAt: DataTypes.DATE,
    consentedAt: { type: DataTypes.DATE, allowNull: false },
    usedAt: DataTypes.DATE,
  },
  {
    indexes: [{ fields: ["phone", "created_at"] }, { fields: ["expires_at"] }],
  },
);
export default RegistrationChallenge;
