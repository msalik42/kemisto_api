import { DataTypes } from "sequelize";
import db from "../config/database.js";
const AccountToken = db.define("AccountToken", {
  tokenHash: { type: DataTypes.STRING(64), primaryKey: true },
  realm: { type: DataTypes.STRING(20), allowNull: false },
  purpose: { type: DataTypes.STRING(20), allowNull: false },
  accountId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  expiresAt: { type: DataTypes.DATE, allowNull: false },
  usedAt: DataTypes.DATE,
});
export default AccountToken;
