import { DataTypes } from "sequelize";
import db from "../config/database.js";
const PlatformAdmin = db.define("PlatformAdmin", {
  id: {
    type: DataTypes.INTEGER.UNSIGNED,
    primaryKey: true,
    autoIncrement: true,
  },
  email: { type: DataTypes.STRING(254), unique: true, allowNull: false },
  passwordHash: { type: DataTypes.STRING(300), allowNull: false },
  active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
});
export default PlatformAdmin;
