import { DataTypes } from "sequelize";
import db from "../config/database.js";
const Business = db.define("Business", {
  id: {
    type: DataTypes.INTEGER.UNSIGNED,
    primaryKey: true,
    autoIncrement: true,
  },
  name: { type: DataTypes.STRING(160), allowNull: false },
  storeLimit: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    defaultValue: 1,
  },
  revision: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
});
export default Business;
