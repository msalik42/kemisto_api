import { DataTypes } from "sequelize";
import db from "../config/database.js";
const DailyMetric = db.define("DailyMetric", {
  id: {
    type: DataTypes.INTEGER.UNSIGNED,
    primaryKey: true,
    autoIncrement: true,
  },
  date: { type: DataTypes.DATEONLY, allowNull: false },
  visits: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  searches: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  contacts: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
});
export default DailyMetric;
