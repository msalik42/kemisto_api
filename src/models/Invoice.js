import { DataTypes } from "sequelize";
import db from "../config/database.js";
const Invoice = db.define("Invoice", {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  plan: { type: DataTypes.STRING(30), allowNull: false },
  amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  status: {
    type: DataTypes.STRING(40),
    allowNull: false,
    defaultValue: "Awaiting payment",
  },
});
export default Invoice;
