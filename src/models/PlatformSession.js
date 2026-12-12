import { DataTypes } from "sequelize";
import db from "../config/database.js";
const PlatformSession = db.define("PlatformSession", {
  tokenHash: { type: DataTypes.STRING(64), primaryKey: true },
  expiresAt: { type: DataTypes.DATE, allowNull: false },
});
export default PlatformSession;
