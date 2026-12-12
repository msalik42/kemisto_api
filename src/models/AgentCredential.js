import { DataTypes } from "sequelize";
import db from "../config/database.js";
export default db.define("AgentCredential", {
  tokenHash: { type: DataTypes.STRING(64), primaryKey: true },
  label: { type: DataTypes.STRING(100), allowNull: false },
});
