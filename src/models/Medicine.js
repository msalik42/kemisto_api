import { DataTypes } from "sequelize";
import db from "../config/database.js";
const id = () => ({
  type: DataTypes.INTEGER.UNSIGNED,
  primaryKey: true,
  autoIncrement: true,
});
const Medicine = db.define(
  "Medicine",
  {
    id: id(),
    name: { type: DataTypes.STRING(180), allowNull: false },
    sku: { type: DataTypes.STRING(100), allowNull: false },
    pack: DataTypes.STRING(100),
    quantity: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: false,
      defaultValue: 0,
    },
    price: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
  },
  { indexes: [{ unique: true, fields: ["pharmacy_id", "sku"] }] },
);

export default Medicine;
