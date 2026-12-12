import { DataTypes } from "sequelize";
import db from "../config/database.js";
const MailMessage = db.define("MailMessage", {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  recipient: { type: DataTypes.STRING(254), allowNull: false },
  subject: { type: DataTypes.STRING(250), allowNull: false },
  body: { type: DataTypes.TEXT, allowNull: false },
  sentAt: DataTypes.DATE,
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
});
export default MailMessage;
