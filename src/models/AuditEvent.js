import { DataTypes } from "sequelize";
import db from "../config/database.js";
const AuditEvent = db.define("AuditEvent", {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  action: { type: DataTypes.STRING(500), allowNull: false },
  actor: { type: DataTypes.STRING(254), allowNull: false },
});
export default AuditEvent;
