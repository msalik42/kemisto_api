import { DataTypes } from "sequelize";
import db from "../config/database.js";
const id = () => ({
  type: DataTypes.INTEGER.UNSIGNED,
  primaryKey: true,
  autoIncrement: true,
});
const Pharmacy = db.define("Pharmacy", {
  id: id(),
  slug: { type: DataTypes.STRING(63), allowNull: false, unique: true },
  name: { type: DataTypes.STRING(160), allowNull: false },
  description: DataTypes.TEXT,
  address: DataTypes.STRING(500),
  city: DataTypes.STRING(100),
  phone: DataTypes.STRING(25),
  email: DataTypes.STRING(254),
  hours: DataTypes.STRING(250),
  published: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  stockUpdatedAt: DataTypes.DATE,
  recordRevision: {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  },
  suspended: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  settings: DataTypes.JSON,
  customDomain: { type: DataTypes.STRING(253), unique: true },
  domainToken: DataTypes.STRING(64),
  domainVerifiedAt: DataTypes.DATE,
});

export default Pharmacy;
