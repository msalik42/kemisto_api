import { DataTypes } from "sequelize";
import db from "../config/database.js";
export default db.define("SyncRun", {
  id: { type: DataTypes.STRING(64), primaryKey: true },
  payloadHash: { type: DataTypes.STRING(64), allowNull: false },
  count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
});
